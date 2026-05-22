import os
import time
import threading
import pandas as pd
from datetime import datetime, timedelta
from kiteconnect import KiteTicker
from py_vollib.black_scholes.implied_volatility import implied_volatility
from py_vollib.black_scholes.greeks.analytical import delta, gamma, rho, theta, vega
from kite_trade import KiteApp
from compute_max_pain import compute_max_pain
from flask import Flask, jsonify, request
from flask_cors import CORS

# --- Configuration ---
ENCTOKEN = os.environ.get("KITE_ENCTOKEN", "").strip() 
PORT = int(os.environ.get("PORT", 5000))

app = Flask(__name__, static_folder='.', static_url_path='')
CORS(app)

latest_data = {}
future_stock_lock = threading.Lock()

@app.route('/')
def index():
    return app.send_static_file('index.html')

@app.route('/api/data')
def get_data():
    sheet_name = request.args.get('sheet', 'nifty').lower()
    mapping = {"nifty": "NIFTY", "bank": "BANKNIFTY", "fin": "FINNIFTY", "mid": "MIDCPNIFTY", "sensex": "SENSEX"}
    internal_key = mapping.get(sheet_name, sheet_name.upper())
    if internal_key in latest_data:
        return jsonify(latest_data[internal_key])
    return jsonify({"error": "Loading..."}), 404

@app.route('/api/future-stocks')
def get_future_stocks():
    return jsonify({"records": []})

class CloudOptionChainAnalyzer:
    def __init__(self, enctoken):
        self.enctoken = enctoken
        self.tick_data = {}
        self.token_symbol = {}
        self.instrument_dict = {}
        self.prev_day_oi = {}
        self.active_instruments = {}
        self.index_map = {"NIFTY": "NSE:NIFTY 50", "BANKNIFTY": "NSE:NIFTY BANK", "FINNIFTY": "NSE:NIFTY FIN SERVICE", "MIDCPNIFTY": "NSE:NIFTY MID SELECT", "SENSEX": "BSE:SENSEX"}
        self.kite = KiteApp(enctoken=self.enctoken)
        
    def initialize_instruments(self):
        print("--- Initializing ---")
        try:
            profile = self.kite.profile()
            if not profile: return False
            print(f"Login Success: {profile.get('user_id')}")
        except: return False

        print("Downloading Instruments...")
        all_inst = pd.DataFrame(self.kite.instruments())
        
        for name, spot_full in self.index_map.items():
            try:
                df = all_inst[all_inst["name"] == name]
                opt_df = df[df["instrument_type"].isin(["CE", "PE"])]
                if opt_df.empty: continue
                
                # Get only nearest 30 strikes to save memory/speed
                spot_token = all_inst[(all_inst["exchange"] == spot_full.split(":")[0]) & (all_inst["tradingsymbol"] == spot_full.split(":")[1])]["instrument_token"].iloc[0]
                self.token_symbol[spot_token] = spot_full

                oc_expiry = sorted(list(opt_df["expiry"].unique()))[0]
                target_opt = opt_df[opt_df["expiry"] == oc_expiry]
                
                for _, row in target_opt.iterrows():
                    key = f"{row['exchange']}:{row['tradingsymbol']}"
                    self.instrument_dict[key] = {"strikePrice": row["strike"], "instrumentType": row["instrument_type"], "token": row["instrument_token"], "parent_index": name}
                    self.token_symbol[row["instrument_token"]] = key
                
                fut_df = df[df["instrument_type"] == "FUT"]
                fut_expiry = sorted(list(fut_df["expiry"].unique()))[0]
                fut_row = fut_df[fut_df["expiry"] == fut_expiry].iloc[0]
                fut_key = f"{fut_row['exchange']}:{fut_row['tradingsymbol']}"
                self.token_symbol[fut_row["instrument_token"]] = fut_key
                self.instrument_dict[fut_key] = {"token": fut_row["instrument_token"], "parent_index": name, "instrumentType": "FUT"}
                
                self.active_instruments[name] = {"oc_expiry": oc_expiry, "fut_symbol": fut_key, "lot_size": int(opt_df["lot_size"].iloc[0])}
            except: pass

        # Start Websocket
        self.kws = KiteTicker(api_key="TradeViaPython", access_token=f"{self.enctoken}&user_id={profile['user_id']}")
        self.kws.on_ticks = lambda ws, ticks: self.handle_ticks(ticks)
        self.kws.on_connect = lambda ws, res: (ws.subscribe(list(self.token_symbol.keys())), ws.set_mode(ws.MODE_FULL, list(self.token_symbol.keys())))
        threading.Thread(target=self.kws.connect, kwargs={"threaded": False}, daemon=True).start()
        
        # Start Background Task for Previous OI (Non-blocking)
        threading.Thread(target=self.fetch_prev_oi_slowly, daemon=True).start()
        return True

    def handle_ticks(self, ticks):
        for tick in ticks:
            sym = self.token_symbol.get(tick["instrument_token"])
            if sym: self.tick_data[sym] = tick

    def fetch_prev_oi_slowly(self):
        # Only fetch for strikes near current market price to be fast
        for token, sym in list(self.token_symbol.items()):
            if ":" not in sym or "INDIA VIX" in sym: continue
            try:
                hist = self.kite.historical_data(token, (datetime.now() - timedelta(days=5)).date(), (datetime.now() - timedelta(days=1)).date(), "day", oi=True)
                if hist: self.prev_day_oi[sym] = hist[-1]["oi"]
                time.sleep(0.4) # Avoid rate limit
            except: pass

    def process_loop(self):
        while True:
            time.sleep(1)
            for name, config in self.active_instruments.items():
                try:
                    spot = self.tick_data.get(self.index_map[name])
                    if not spot: continue
                    
                    option_chain = {}
                    for sym, inst in self.instrument_dict.items():
                        if inst.get("parent_index") != name: continue
                        tick = self.tick_data.get(sym)
                        if not tick: continue
                        
                        ltp = tick["last_price"]
                        option_chain[sym] = {
                            "Strike_Price": inst["strikePrice"], "instrumentType": inst["instrumentType"],
                            "LTP": ltp, "LTP_Change": ltp - tick["ohlc"]["close"] if ltp else 0,
                            "Total_traded_volume": tick["volume_traded"],
                            "OI": int(tick["oi"] / config["lot_size"]),
                            "ch_OI": int((tick["oi"] - self.prev_day_oi.get(sym, 0)) / config["lot_size"])
                        }
                    
                    if option_chain:
                        df = pd.DataFrame(option_chain).transpose()
                        latest_data[name] = {
                            "option_chain": df.to_dict(orient="index"),
                            "spot": {"last_price": spot["last_price"], "ohlc": spot["ohlc"], "symbol": name},
                            "future": {"last_price": self.tick_data.get(config["fut_symbol"], {}).get("last_price", 0)},
                            "summary": {"sum_oi_ce": int(df[df["instrumentType"]=="CE"]["OI"].sum()), "sum_oi_pe": int(df[df["instrumentType"]=="PE"]["OI"].sum())}
                        }
                except: pass

if __name__ == "__main__":
    def run_backend():
        analyzer = CloudOptionChainAnalyzer(ENCTOKEN)
        if analyzer.initialize_instruments():
            analyzer.process_loop()

    threading.Thread(target=run_backend, daemon=True).start()
    app.run(host='0.0.0.0', port=PORT)
