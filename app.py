import os
import time
import threading
import copy
import pandas as pd
from datetime import datetime, timedelta
from kiteconnect import KiteTicker
from py_vollib.black_scholes.implied_volatility import implied_volatility
from py_vollib.black_scholes.greeks.analytical import delta, gamma, rho, theta, vega
from kite_trade import KiteApp
from compute_max_pain import compute_max_pain
from flask import Flask, jsonify, request
from flask_cors import CORS
import math

# --- Configuration & Environment Variables ---
# In Render.com, set these as Environment Variables
ENCTOKEN = os.environ.get("KITE_ENCTOKEN", "") 
PORT = int(os.environ.get("PORT", 5000))

# Fallback for local testing (reading from file)
if not ENCTOKEN:
    try:
        with open("accessToken.txt", "r") as f:
            ENCTOKEN = f.read().strip()
    except:
        print("WARNING: No KITE_ENCTOKEN found in environment or accessToken.txt")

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
    # Map friendly names to internal keys
    mapping = {
        "nifty": "NIFTY",
        "bank": "BANKNIFTY",
        "fin": "FINNIFTY",
        "mid": "MIDCPNIFTY",
        "sensex": "SENSEX"
    }
    internal_key = mapping.get(sheet_name, sheet_name.upper())
    if internal_key in latest_data:
        return jsonify(latest_data[internal_key])
    return jsonify({"error": f"No data available for {internal_key}"}), 404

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
        self.exchange_df = None
        self.active_instruments = {} # symbol -> {oc_expiry, fut_expiry, fut_symbol, lot_size}
        
        self.index_map = {
            "NIFTY": "NSE:NIFTY 50",
            "BANKNIFTY": "NSE:NIFTY BANK", 
            "FINNIFTY": "NSE:NIFTY FIN SERVICE",
            "MIDCPNIFTY": "NSE:NIFTY MID SELECT",
            "SENSEX": "BSE:SENSEX"
        }
        
        self.kite = KiteApp(enctoken=self.enctoken)
        self.kws = None
        
    def start_websocket(self):
        user_id = self.kite.profile()["user_id"]
        self.kws = KiteTicker(api_key="TradeViaPython", access_token=f"{self.enctoken}&user_id={user_id}")
        self.kws.on_ticks = self.on_ticks
        self.kws.on_connect = self.on_connect
        self.kws.connect(threaded=True)
        print("Websocket: Connection initiated")

    def on_connect(self, ws, response):
        print("Websocket: Connected")
        if self.token_symbol:
            ws.subscribe(list(self.token_symbol.keys()))
            ws.set_mode(ws.MODE_FULL, list(self.token_symbol.keys()))

    def on_ticks(self, ws, ticks):
        for tick in ticks:
            symbol = self.token_symbol.get(tick["instrument_token"])
            if symbol:
                self.tick_data[symbol] = tick

    def initialize_instruments(self):
        print("Initializing instruments...")
        self.exchange_df = pd.DataFrame(self.kite.instruments())
        
        for name in self.index_map.keys():
            try:
                df = self.exchange_df[self.exchange_df["name"] == name]
                
                # Nearest Option Expiry
                opt_df = df[df["instrument_type"].isin(["CE", "PE"])]
                oc_expiry = sorted(list(opt_df["expiry"].unique()))[0]
                
                # Nearest Future Expiry
                fut_df = df[df["instrument_type"] == "FUT"]
                fut_expiry = sorted(list(fut_df["expiry"].unique()))[0]
                
                lot_size = int(opt_df["lot_size"].iloc[0])
                
                # Get FUT symbol
                fut_symbol = fut_df[fut_df["expiry"] == fut_expiry]["tradingsymbol"].iloc[0]
                fut_key = f"{fut_df['exchange'].iloc[0]}:{fut_symbol}"
                
                self.active_instruments[name] = {
                    "oc_expiry": oc_expiry,
                    "fut_expiry": fut_expiry,
                    "fut_symbol": fut_key,
                    "lot_size": lot_size
                }
                
                # Map Option Tokens
                target_opt = opt_df[opt_df["expiry"] == oc_expiry]
                for _, row in target_opt.iterrows():
                    key = f"{row['exchange']}:{row['tradingsymbol']}"
                    self.instrument_dict[key] = {
                        "strikePrice": row["strike"],
                        "instrumentType": row["instrument_type"],
                        "token": row["instrument_token"],
                        "parent_index": name
                    }
                    self.token_symbol[row["instrument_token"]] = key
                
                # Map FUT Token
                fut_token = fut_df[fut_df["expiry"] == fut_expiry]["instrument_token"].iloc[0]
                self.token_symbol[fut_token] = fut_key
                self.instrument_dict[fut_key] = {"token": fut_token, "parent_index": name, "instrumentType": "FUT"}
                
                # Map Spot Token
                spot_full = self.index_map[name]
                exch, sym = spot_full.split(":")
                spot_token = self.exchange_df[(self.exchange_df["exchange"] == exch) & (self.exchange_df["tradingsymbol"] == sym)]["instrument_token"].iloc[0]
                self.token_symbol[spot_token] = spot_full
                
            except Exception as e:
                print(f"Error initializing {name}: {e}")

        # VIX
        vix_token = self.exchange_df[(self.exchange_df["exchange"] == "NSE") & (self.exchange_df["tradingsymbol"] == "INDIA VIX")]["instrument_token"].iloc[0]
        self.token_symbol[vix_token] = "NSE:INDIA VIX"
        
        self.start_websocket()
        self.fetch_prev_oi()

    def fetch_prev_oi(self):
        print("Fetching previous day OI...")
        for token, symbol in self.token_symbol.items():
            if ":" not in symbol: continue # Skip if not a full symbol
            try:
                hist = self.kite.historical_data(token, (datetime.now() - timedelta(days=5)).date(), (datetime.now() - timedelta(days=1)).date(), "day", oi=True)
                if hist:
                    self.prev_day_oi[symbol] = hist[-1]["oi"]
            except:
                pass
        print("Previous day OI fetch complete.")

    def calculate_greeks(self, premium, expiry, asset_price, strike_price, instrument_type):
        try:
            t = ((datetime(expiry.year, expiry.month, expiry.day, 15, 30) - datetime.now()) / timedelta(days=1)) / 365
            if premium <= 0 or t <= 0 or asset_price <= 0: return {}
            flag = instrument_type[0].lower()
            iv = implied_volatility(premium, asset_price, strike_price, t, 0.1, flag)
            return {
                "IV": iv,
                "Delta": delta(flag, asset_price, strike_price, t, 0.1, iv)
            }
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
                    # Filter instruments for this index
                    idx_opts = {k: v for k, v in self.instrument_dict.items() if v.get("parent_index") == index_name and v.get("instrumentType") in ["CE", "PE"]}
                    
                    for symbol_key, inst in idx_opts.items():
                        tick = self.tick_data.get(symbol_key)
                        if not tick: continue
                        
                        ltp = tick["last_price"]
                        prev_oi = self.prev_day_oi.get(symbol_key, 0)
                        
                        greeks = self.calculate_greeks(ltp, config["oc_expiry"], spot_data["last_price"], inst["strikePrice"], inst["instrumentType"])
                        
                        option_chain[symbol_key] = {
                            "Strike_Price": inst["strikePrice"],
                            "instrumentType": inst["instrumentType"],
                            "LTP": ltp,
                            "LTP_Change": ltp - tick["ohlc"]["close"] if ltp else 0,
                            "Total_traded_volume": tick["volume_traded"],
                            "OI": int(tick["oi"] / config["lot_size"]),
                            "ch_OI": int((tick["oi"] - prev_oi) / config["lot_size"]),
                            "Delta(Spot)": greeks.get("Delta", 0),
                            "IV(Spot)": greeks.get("IV", 0)
                        }
                    
                    if not option_chain: continue
                    
                    df = pd.DataFrame(option_chain).transpose()
                    
                    # Summary calculations
                    ce_df = df[df["instrumentType"] == "CE"]
                    pe_df = df[df["instrumentType"] == "PE"]
                    
                    # Operator / Retailer (Simplified logic from your original script)
                    participant_data = self.get_participant_data(ce_df, pe_df)
                    max_pain = compute_max_pain(df)
                    
                    latest_data[index_name] = {
                        "option_chain": df.replace({float('nan'): None}).to_dict(orient="index"),
                        "spot": {"last_price": spot_data["last_price"], "ohlc": spot_data["ohlc"], "symbol": index_name},
                        "future": {"last_price": fut_data.get("last_price", 0), "ohlc": fut_data.get("ohlc", {}), "symbol": config["fut_symbol"]},
                        "vix": vix_data,
                        "summary": {
                            "max_pain": max_pain.get("max_pain_strike", 0),
                            "sum_oi_ce": int(ce_df["OI"].sum()),
                            "sum_oi_pe": int(pe_df["OI"].sum()),
                            "sum_coi_ce": int(ce_df["ch_OI"].sum()),
                            "sum_coi_pe": int(pe_df["ch_OI"].sum()),
                            "operator_retailer": participant_data
                        }
                    }
                except Exception as e:
                    print(f"Error processing {index_name}: {e}")

    def get_participant_data(self, ce_data, pe_data):
        if ce_data.empty or pe_data.empty: return {}
        try:
            m_cv = ce_data.loc[ce_data["Total_traded_volume"].idxmax()]
            m_pv = pe_data.loc[pe_data["Total_traded_volume"].idxmax()]
            c_ratio = m_cv["ch_OI"] / m_cv["Total_traded_volume"] if m_cv["Total_traded_volume"] else 0
            p_ratio = m_pv["ch_OI"] / m_pv["Total_traded_volume"] if m_pv["Total_traded_volume"] else 0
            
            side = "OPERATOR" if c_ratio < p_ratio else "RETAILER"
            return {
                "buying_side": "OPERATOR" if side == "RETAILER" else "RETAILER",
                "selling_side": side,
                "call_ratio": c_ratio,
                "put_ratio": p_ratio,
                "operator_oi": int(m_pv["OI"] if side == "OPERATOR" else m_cv["OI"]),
                "retailer_oi": int(m_cv["OI"] if side == "OPERATOR" else m_pv["OI"]),
                "max_call_volume": int(m_cv["Total_traded_volume"]),
                "max_put_volume": int(m_pv["Total_traded_volume"]),
                "call_max_volume_strike": m_cv["Strike_Price"],
                "put_max_volume_strike": m_pv["Strike_Price"]
            }
        except: return {}

def run_future_stock_feed(enctoken):
    global latest_future_stock_data
    try:
        kite = KiteApp(enctoken=enctoken)
        instruments = pd.DataFrame(kite.instruments())
        # Filter for top FNO stocks
        fno_stocks = instruments[(instruments["segment"] == "NFO-FUT")].copy()
        fno_stocks["expiry"] = pd.to_datetime(fno_stocks["expiry"])
        near_expiry = fno_stocks["expiry"].min()
        near_futs = fno_stocks[fno_stocks["expiry"] == near_expiry].head(100) # Track top 100
        
        stock_map = {row["instrument_token"]: row["tradingsymbol"] for _, row in near_futs.iterrows()}
        token_list = list(stock_map.keys())
        
        # Add Cash tokens for Price Change
        for _, row in near_futs.iterrows():
            try:
                cash_token = instruments[(instruments["exchange"] == "NSE") & (instruments["tradingsymbol"] == row["name"])]["instrument_token"].iloc[0]
                stock_map[cash_token] = row["name"]
                token_list.append(cash_token)
            except: pass

        ltp_cache = {}
        prev_oi = {}
        
        # Fetch Prev OI
        for token in list(stock_map.keys()):
            try:
                hist = kite.historical_data(token, (datetime.now() - timedelta(days=5)).date(), (datetime.now() - timedelta(days=1)).date(), "day", oi=True)
                if hist: prev_oi[token] = hist[-1]["oi"]
            except: pass

        def on_ticks(ws, ticks):
            for tick in ticks:
                sym = stock_map.get(tick["instrument_token"])
                if not sym: continue
                ltp_cache[sym] = tick

        user_id = kite.profile()["user_id"]
        kws = KiteTicker(api_key="TradeViaPython", access_token=f"{enctoken}&user_id={user_id}")
        kws.on_ticks = on_ticks
        kws.on_connect = lambda ws, res: ws.subscribe(token_list)
        kws.connect(threaded=True)
        
        while True:
            time.sleep(2)
            records = []
            for token, sym in stock_map.items():
                if sym not in ltp_cache: continue
                tick = ltp_cache[sym]
                is_fut = "FUT" in sym
                if not is_fut: continue
                
                ch_oi = tick.get("oi", 0) - prev_oi.get(token, 0)
                price_chg = tick["last_price"] - tick["ohlc"]["close"]
                
                trend = "NEUTRAL"
                if price_chg > 0 and ch_oi > 0: trend = "LONG BUILDUP"
                elif price_chg < 0 and ch_oi < 0: trend = "LONG LIQUIDATION"
                elif price_chg > 0 and ch_oi < 0: trend = "SHORT COVERING"
                elif price_chg < 0 and ch_oi > 0: trend = "SHORT BUILDUP"
                
                records.append({
                    "symbol": sym,
                    "LTP": tick["last_price"],
                    "Oi": tick.get("oi", 0),
                    "ch_OI": ch_oi,
                    "Trend": trend,
                    "Open": tick["ohlc"]["open"],
                    "High": tick["ohlc"]["high"],
                    "Low": tick["ohlc"]["low"],
                    "Close": tick["ohlc"]["close"],
                    "is_future": True
                })
            
            with future_stock_lock:
                latest_future_stock_data = {
                    "records": records,
                    "last_updated": datetime.now().isoformat(),
                    "count": len(records)
                }
    except Exception as e:
        print(f"Future Stock Feed Error: {e}")

if __name__ == "__main__":
    if ENCTOKEN:
        analyzer = CloudOptionChainAnalyzer(ENCTOKEN)
        analyzer.initialize_instruments()
        
        # Start Threads
        threading.Thread(target=analyzer.process_loop, daemon=True).start()
        threading.Thread(target=run_future_stock_feed, args=(ENCTOKEN,), daemon=True).start()
        
        app.run(host='0.0.0.0', port=PORT)
    else:
        print("ERROR: Cannot start without KITE_ENCTOKEN")
