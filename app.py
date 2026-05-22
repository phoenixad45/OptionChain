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

# --- Configuration & Environment Variables ---
ENCTOKEN = os.environ.get("KITE_ENCTOKEN", "").strip() 
PORT = int(os.environ.get("PORT", 5000))

app = Flask(__name__, static_folder='.', static_url_path='')
CORS(app)

latest_data = {}
latest_future_stock_data = {"records": [], "last_updated": None, "count": 0}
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
    return jsonify({"error": f"No data available for {internal_key}. Data is still loading or token is invalid."}), 404

@app.route('/api/future-stocks')
def get_future_stocks():
    with future_stock_lock:
        return jsonify(latest_future_stock_data)

class CloudOptionChainAnalyzer:
    def __init__(self, enctoken):
        self.enctoken = enctoken
        self.tick_data = {}
        self.token_symbol = {}
        self.instrument_dict = {}
        self.prev_day_oi = {}
        self.active_instruments = {}
        self.index_map = {
            "NIFTY": "NSE:NIFTY 50",
            "BANKNIFTY": "NSE:NIFTY BANK", 
            "FINNIFTY": "NSE:NIFTY FIN SERVICE",
            "MIDCPNIFTY": "NSE:NIFTY MID SELECT",
            "SENSEX": "BSE:SENSEX"
        }
        self.kite = KiteApp(enctoken=self.enctoken)
        
    def initialize_instruments(self):
        print("--- Starting Service Initialization ---")
        try:
            profile = self.kite.profile()
            if not profile:
                print("!!! ERROR: Invalid ENCTOKEN. Profile returned None. Please update your KITE_ENCTOKEN in Render.")
                return False
            print(f"Logged in as: {profile.get('user_id')}")
        except Exception as e:
            print(f"!!! LOGIN FAILED: {e}")
            return False

        print("Downloading instruments (this may take 1-2 mins)...")
        self.exchange_df = pd.DataFrame(self.kite.instruments())
        
        for name in self.index_map.keys():
            try:
                df = self.exchange_df[self.exchange_df["name"] == name]
                opt_df = df[df["instrument_type"].isin(["CE", "PE"])]
                if opt_df.empty: continue
                oc_expiry = sorted(list(opt_df["expiry"].unique()))[0]
                fut_df = df[df["instrument_type"] == "FUT"]
                fut_expiry = sorted(list(fut_df["expiry"].unique()))[0]
                lot_size = int(opt_df["lot_size"].iloc[0])
                fut_symbol = fut_df[fut_df["expiry"] == fut_expiry]["tradingsymbol"].iloc[0]
                fut_key = f"{fut_df['exchange'].iloc[0]}:{fut_symbol}"
                
                self.active_instruments[name] = {"oc_expiry": oc_expiry, "fut_expiry": fut_expiry, "fut_symbol": fut_key, "lot_size": lot_size}
                
                target_opt = opt_df[opt_df["expiry"] == oc_expiry]
                for _, row in target_opt.iterrows():
                    key = f"{row['exchange']}:{row['tradingsymbol']}"
                    self.instrument_dict[key] = {"strikePrice": row["strike"], "instrumentType": row["instrument_type"], "token": row["instrument_token"], "parent_index": name}
                    self.token_symbol[row["instrument_token"]] = key
                
                fut_token = fut_df[fut_df["expiry"] == fut_expiry]["instrument_token"].iloc[0]
                self.token_symbol[fut_token] = fut_key
                self.instrument_dict[fut_key] = {"token": fut_token, "parent_index": name, "instrumentType": "FUT"}
                
                spot_full = self.index_map[name]
                exch, sym = spot_full.split(":")
                spot_token = self.exchange_df[(self.exchange_df["exchange"] == exch) & (self.exchange_df["tradingsymbol"] == sym)]["instrument_token"].iloc[0]
                self.token_symbol[spot_token] = spot_full
            except: pass

        vix_token = self.exchange_df[(self.exchange_df["exchange"] == "NSE") & (self.exchange_df["tradingsymbol"] == "INDIA VIX")]["instrument_token"].iloc[0]
        self.token_symbol[vix_token] = "NSE:INDIA VIX"
        
        self.start_websocket(profile.get('user_id'))
        self.fetch_prev_oi()
        return True

    def start_websocket(self, user_id):
        self.kws = KiteTicker(api_key="TradeViaPython", access_token=f"{self.enctoken}&user_id={user_id}")
        self.kws.on_ticks = lambda ws, ticks: self.handle_ticks(ticks)
        self.kws.on_connect = lambda ws, res: (ws.subscribe(list(self.token_symbol.keys())), ws.set_mode(ws.MODE_FULL, list(self.token_symbol.keys())))
        threading.Thread(target=self.kws.connect, kwargs={"threaded": False}, daemon=True).start()
        print("Websocket thread started.")

    def handle_ticks(self, ticks):
        for tick in ticks:
            symbol = self.token_symbol.get(tick["instrument_token"])
            if symbol: self.tick_data[symbol] = tick

    def fetch_prev_oi(self):
        for token, symbol in self.token_symbol.items():
            if ":" not in symbol: continue
            try:
                hist = self.kite.historical_data(token, (datetime.now() - timedelta(days=5)).date(), (datetime.now() - timedelta(days=1)).date(), "day", oi=True)
                if hist: self.prev_day_oi[symbol] = hist[-1]["oi"]
            except: pass

    def calculate_greeks(self, premium, expiry, asset_price, strike_price, instrument_type):
        try:
            t = ((datetime(expiry.year, expiry.month, expiry.day, 15, 30) - datetime.now()) / timedelta(days=1)) / 365
            if premium <= 0 or t <= 0 or asset_price <= 0: return {}
            flag = instrument_type[0].lower()
            iv = implied_volatility(premium, asset_price, strike_price, t, 0.1, flag)
            return {"IV": iv, "Delta": delta(flag, asset_price, strike_price, t, 0.1, iv)}
        except: return {}

    def process_loop(self):
        while True:
            time.sleep(1)
            if not self.tick_data: continue
            vix_data = self.tick_data.get("NSE:INDIA VIX", {})
            for index_name, config in self.active_instruments.items():
                try:
                    spot_key = self.index_map[index_name]
                    spot_data = self.tick_data.get(spot_key, {})
                    fut_data = self.tick_data.get(config["fut_symbol"], {})
                    if not spot_data: continue
                    option_chain = {}
                    idx_opts = {k: v for k, v in self.instrument_dict.items() if v.get("parent_index") == index_name}
                    for symbol_key, inst in idx_opts.items():
                        tick = self.tick_data.get(symbol_key)
                        if not tick: continue
                        ltp = tick["last_price"]
                        greeks = self.calculate_greeks(ltp, config["oc_expiry"], spot_data["last_price"], inst["strikePrice"], inst["instrumentType"])
                        option_chain[symbol_key] = {
                            "Strike_Price": inst["strikePrice"], "instrumentType": inst["instrumentType"],
                            "LTP": ltp, "LTP_Change": ltp - tick["ohlc"]["close"] if ltp else 0,
                            "Total_traded_volume": tick["volume_traded"],
                            "OI": int(tick["oi"] / config["lot_size"]),
                            "ch_OI": int((tick["oi"] - self.prev_day_oi.get(symbol_key, 0)) / config["lot_size"]),
                            "Delta(Spot)": greeks.get("Delta", 0), "IV(Spot)": greeks.get("IV", 0)
                        }
                    if not option_chain: continue
                    df = pd.DataFrame(option_chain).transpose()
                    ce_df = df[df["instrumentType"] == "CE"]
                    pe_df = df[df["instrumentType"] == "PE"]
                    latest_data[index_name] = {
                        "option_chain": df.replace({float('nan'): None}).to_dict(orient="index"),
                        "spot": {"last_price": spot_data["last_price"], "ohlc": spot_data["ohlc"], "symbol": index_name},
                        "future": {"last_price": fut_data.get("last_price", 0), "ohlc": fut_data.get("ohlc", {}), "symbol": config["fut_symbol"]},
                        "vix": vix_data,
                        "summary": {
                            "max_pain": compute_max_pain(df).get("max_pain_strike", 0),
                            "sum_oi_ce": int(ce_df["OI"].sum()), "sum_oi_pe": int(pe_df["OI"].sum()),
                            "sum_coi_ce": int(ce_df["ch_OI"].sum()), "sum_coi_pe": int(pe_df["ch_OI"].sum())
                        }
                    }
                except: pass

def start_services():
    print("Background services starting...")
    analyzer = CloudOptionChainAnalyzer(ENCTOKEN)
    if analyzer.initialize_instruments():
        threading.Thread(target=analyzer.process_loop, daemon=True).start()
    else:
        print("--- Services failed to start. Fix token and restart. ---")

if __name__ == "__main__":
    if ENCTOKEN:
        threading.Thread(target=start_services, daemon=True).start()
        print(f"Flask starting on port {PORT}")
        app.run(host='0.0.0.0', port=PORT)
    else:
        print("ERROR: KITE_ENCTOKEN is empty.")
