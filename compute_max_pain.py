import argparse
import pandas as pd
import numpy as np
import os


def compute_max_pain(df, lot_size=1):
    df = df.copy()
    # Normalize option type labels
    df['instrumentType'] = df['instrumentType'].astype(str).str.upper()
    # Accept common names for calls and puts
    ce = df[df['instrumentType'].str.contains('C')]
    pe = df[df['instrumentType'].str.contains('P')]

    oi_ce = ce.groupby('Strike_Price')['OI'].sum()
    oi_pe = pe.groupby('Strike_Price')['OI'].sum()

    strikes = sorted(set(oi_ce.index).union(oi_pe.index))
    if len(strikes) == 0:
        raise ValueError('No strikes found in data')

    pains = {}
    for S in strikes:
        total = 0.0
        for K in strikes:
            call_oi = float(oi_ce.get(K, 0))
            put_oi = float(oi_pe.get(K, 0))
            total += max(0.0, S - K) * call_oi * lot_size
            total += max(0.0, K - S) * put_oi * lot_size
        pains[S] = total

    min_strike = min(pains, key=pains.get)
    result = pd.DataFrame([{'strike': k, 'pain': v} for k, v in pains.items()])
    result = result.sort_values('pain')
    return {
        'max_pain_strike': int(min_strike),
        'pain_table': result.reset_index(drop=True)
    }


def load_csv(path):
    df = pd.read_csv(path)
    # Ensure required columns exist
    required = {'Strike_Price', 'instrumentType', 'OI'}
    if not required.issubset(set(df.columns)):
        raise ValueError(f'CSV must contain columns: {required} (found: {list(df.columns)})')
    return df


def main():
    p = argparse.ArgumentParser(description='Compute Max Pain from an option chain CSV')
    p.add_argument('--csv', help='Path to option chain CSV', required=False)
    p.add_argument('--lot-size', help='Lot size multiplier (default 1)', type=float, default=1.0)
    args = p.parse_args()

    if not args.csv:
        print('No --csv provided. Please export your option chain DataFrame to CSV and pass --csv path')
        return

    df = load_csv(args.csv)
    out = compute_max_pain(df, lot_size=args.lot_size)
    print('Max pain strike:', out['max_pain_strike'])
    print('\nTop 10 lowest pain values:')
    print(out['pain_table'].head(10).to_string(index=False))


# if __name__ == '__main__':
#     main()
