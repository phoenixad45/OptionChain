let currentSheet = 'nifty';
let currentStrikeCount = '20';
let isConnecting = false;

// Chart Instances
let oiChartInstance = null;
let chgOiChartInstance = null;
let participantPieChartInstance = null;
let historyChartInstance1 = null;
let historyChartInstance2 = null;
let coiVolumeChartInstance = null;

// History State
let coiHistory = {}; 
let coiVolumeHistory = {};
let currentDataSnapshot = null;
let currentFutureStocksSnapshot = null;
let hasRecordedFirst = false;
let activeView = 'chain';

// DOM Elements
const sheetSelector = document.getElementById('sheet-selector');
const strikeCountSelector = document.getElementById('strike-count-selector');
const historyStrikeSelector1 = document.getElementById('history-strike-selector-1');
const historyStrikeSelector2 = document.getElementById('history-strike-selector-2');
const connStatus = document.getElementById('connection-status');
const dot = document.querySelector('.dot');
const lastUpdated = document.getElementById('last-updated');
const futureStocksUpdated = document.getElementById('future-stocks-updated');
const futureHeatmapMetric = document.getElementById('future-heatmap-metric');
const futureHeatmapFilter = document.getElementById('future-heatmap-filter');
const futureUniverseFilter = document.getElementById('future-universe-filter');
const futureHeatmapTrend = document.getElementById('future-heatmap-trend');

// Summary Elements
const spotSymbolName = document.getElementById('spot-symbol-name');
const spotLtp = document.getElementById('spot-ltp');
const spotChange = document.getElementById('spot-change');
const futSymbolName = document.getElementById('fut-symbol-name');
const futLtp = document.getElementById('fut-ltp');
const futChange = document.getElementById('fut-change');
const vixLtp = document.getElementById('vix-ltp');
const vixChange = document.getElementById('vix-change');
const maxPain = document.getElementById('max-pain');

// OI Elements
const callOiTotal = document.getElementById('call-oi-total');
const putOiTotal = document.getElementById('put-oi-total');
const callCoiTotal = document.getElementById('call-coi-total');
const putCoiTotal = document.getElementById('put-coi-total');

// Max Elements
const maxCallOi = document.getElementById('max-call-oi');
const maxPutOi = document.getElementById('max-put-oi');
const maxCallCoi = document.getElementById('max-call-coi');
const maxPutCoi = document.getElementById('max-put-coi');
const maxCallVolume = document.getElementById('max-call-volume');
const maxPutVolume = document.getElementById('max-put-volume');
const participantBuySide = document.getElementById('participant-buy-side');
const participantSellSide = document.getElementById('participant-sell-side');
const participantMaxCallVolume = document.getElementById('participant-max-call-volume');
const participantMaxPutVolume = document.getElementById('participant-max-put-volume');
const participantCallCoiVolume = document.getElementById('participant-call-coi-volume');
const participantPutCoiVolume = document.getElementById('participant-put-coi-volume');
const participantCallOiMaxVolume = document.getElementById('participant-call-oi-max-volume');
const participantPutOiMaxVolume = document.getElementById('participant-put-oi-max-volume');

// Table
const tableBody = document.getElementById('option-chain-body');
const chainTitle = document.getElementById('chain-title');
const futureStocksBody = document.getElementById('future-stocks-body');
const futureHeatmap = document.getElementById('future-heatmap');
const futureAdvancers = document.getElementById('future-advancers');
const futureDecliners = document.getElementById('future-decliners');
const futureTopGainer = document.getElementById('future-top-gainer');
const futureTopLoser = document.getElementById('future-top-loser');
const futureHeatmapSummary = document.getElementById('future-heatmap-summary');

const NIFTY_50_SYMBOLS = new Set([
    'ADANIENT', 'ADANIPORTS', 'APOLLOHOSP', 'ASIANPAINT', 'AXISBANK',
    'BAJAJ-AUTO', 'BAJFINANCE', 'BAJAJFINSV', 'BEL', 'BHARTIARTL',
    'BPCL', 'CIPLA', 'COALINDIA', 'DRREDDY', 'EICHERMOT',
    'GRASIM', 'HCLTECH', 'HDFCBANK', 'HDFCLIFE', 'HEROMOTOCO',
    'HINDALCO', 'HINDUNILVR', 'ICICIBANK', 'INDUSINDBK', 'INFY',
    'ITC', 'JIOFIN', 'JSWSTEEL', 'KOTAKBANK', 'LT',
    'M&M', 'MARUTI', 'NESTLEIND', 'NTPC', 'ONGC',
    'POWERGRID', 'RELIANCE', 'SBILIFE', 'SBIN', 'SHRIRAMFIN',
    'SUNPHARMA', 'TATACONSUM', 'TATAMOTORS', 'TATASTEEL', 'TCS',
    'TECHM', 'TITAN', 'TRENT', 'ULTRACEMCO', 'WIPRO'
]);

const INDEX_FUTURE_SYMBOLS = new Set([
    'NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX', 'SENSEX50'
]);

sheetSelector.addEventListener('change', (e) => {
    currentSheet = e.target.value;
    fetchData(); // Fetch immediately on change
});

strikeCountSelector.addEventListener('change', (e) => {
    currentStrikeCount = e.target.value;
    fetchData(); // Fetch immediately on change
});

function formatNumber(num) {
    if (num === null || num === undefined || isNaN(num)) return '--';
    return Number(num).toLocaleString('en-IN');
}

function formatDecimal(num, decimals = 2) {
    if (num === null || num === undefined || isNaN(num)) return '--';
    return Number(num).toFixed(decimals);
}

function setChangeColor(element, value) {
    if (value > 0) {
        element.style.color = 'var(--positive)';
        element.textContent = `+${formatDecimal(value)}`;
    } else if (value < 0) {
        element.style.color = 'var(--negative)';
        element.textContent = `${formatDecimal(value)}`;
    } else {
        element.style.color = 'var(--text-secondary)';
        element.textContent = '0.00';
    }
}

async function fetchData() {
    if (isConnecting) return;
    
    try {
        const response = await fetch(`/api/data?sheet=${currentSheet}`);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        currentDataSnapshot = data;
        
        if (!hasRecordedFirst) {
            hasRecordedFirst = true;
            recordHistoricalData();
            setInterval(recordHistoricalData, 3 * 60 * 1000); // Record every 3 minutes
        }
        
        // Update connection status
        dot.classList.remove('offline');
        connStatus.textContent = 'Live';
        connStatus.style.color = 'var(--positive)';
        
        updateDashboard(data);
        
    } catch (error) {
        console.error("Error fetching data:", error);
        dot.classList.add('offline');
        connStatus.textContent = 'Offline';
        connStatus.style.color = 'var(--negative)';
    }
}

async function fetchFutureStocks() {
    try {
        const response = await fetch('/api/future-stocks');

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        currentFutureStocksSnapshot = data;

        if (activeView === 'futureStocks' || activeView === 'futureHeatmap') {
            renderFutureStocks(data);
        }
    } catch (error) {
        console.error("Error fetching future stock data:", error);
        if (futureStocksBody && (activeView === 'futureStocks' || activeView === 'futureHeatmap')) {
            futureStocksBody.innerHTML = '<tr><td colspan="9" class="empty-cell">Future stock feed offline</td></tr>';
            if (futureHeatmap) futureHeatmap.innerHTML = '<div class="empty-cell">Future stock feed offline</div>';
        }
    }
}

function updateDashboard(data) {
    const now = new Date();
    lastUpdated.textContent = `Last update: ${now.toLocaleTimeString()}`;

    // Update Market Summary
    if (data.spot) {
        if (spotSymbolName && data.spot.symbol) {
            spotSymbolName.textContent = `${data.spot.symbol} SPOT`;
            if (chainTitle) {
                chainTitle.textContent = `Live Option Chain - ${data.spot.symbol}`;
            }
        }
        spotLtp.textContent = formatDecimal(data.spot.last_price);
        const sChg = data.spot.last_price - (data.spot.ohlc?.close || 0);
        setChangeColor(spotChange, sChg);
    }
    
    if (data.future) {
        if (futSymbolName && data.future.symbol) {
            futSymbolName.textContent = `${data.future.symbol} FUT`;
        }
        futLtp.textContent = formatDecimal(data.future.last_price);
        const fChg = data.future.last_price - (data.future.ohlc?.close || 0);
        setChangeColor(futChange, fChg);
    }
    
    if (data.vix) {
        vixLtp.textContent = formatDecimal(data.vix.last_price);
        const vChg = data.vix.last_price - (data.vix.ohlc?.close || 0);
        setChangeColor(vixChange, vChg);
    }

    // Update OI Summary
    if (data.summary) {
        maxPain.textContent = data.summary.max_pain || '--';
        callOiTotal.textContent = formatNumber(data.summary.sum_oi_ce);
        putOiTotal.textContent = formatNumber(data.summary.sum_oi_pe);
        callCoiTotal.textContent = formatNumber(data.summary.sum_coi_ce);
        putCoiTotal.textContent = formatNumber(data.summary.sum_coi_pe);
        renderParticipantPieChart(data.summary.operator_retailer);
        renderParticipantFormula(data.summary.operator_retailer);
    }

    // Update Option Chain Table
    if (data.option_chain) {
        let mCOI = { val: -Infinity, strike: 0 };
        let mPOI = { val: -Infinity, strike: 0 };
        let mCCOI = { val: -Infinity, strike: 0 };
        let mPCOI = { val: -Infinity, strike: 0 };
        let mCVol = { val: -Infinity, strike: 0 };
        let mPVol = { val: -Infinity, strike: 0 };

        Object.values(data.option_chain).forEach(item => {
            const strike = item.Strike_Price;
            const oi = item.OI || 0;
            const coi = item.ch_OI || 0;
            const volume = item.Total_traded_volume || 0;
            
            if (item.instrumentType === 'CE') {
                if (oi > mCOI.val) { mCOI.val = oi; mCOI.strike = strike; }
                if (coi > mCCOI.val) { mCCOI.val = coi; mCCOI.strike = strike; }
                if (volume > mCVol.val) { mCVol.val = volume; mCVol.strike = strike; }
            } else if (item.instrumentType === 'PE') {
                if (oi > mPOI.val) { mPOI.val = oi; mPOI.strike = strike; }
                if (coi > mPCOI.val) { mPCOI.val = coi; mPCOI.strike = strike; }
                if (volume > mPVol.val) { mPVol.val = volume; mPVol.strike = strike; }
            }
        });

        const formatMax = (m) => m.val > -Infinity ? `${m.strike} <span style="font-size: 0.7em; font-weight: 400; opacity: 0.8">(${formatNumber(m.val)})</span>` : '--';
        
        if (maxCallOi) maxCallOi.innerHTML = formatMax(mCOI);
        if (maxPutOi) maxPutOi.innerHTML = formatMax(mPOI);
        if (maxCallCoi) maxCallCoi.innerHTML = formatMax(mCCOI);
        if (maxPutCoi) maxPutCoi.innerHTML = formatMax(mPCOI);
        if (maxCallVolume) maxCallVolume.innerHTML = formatMax(mCVol);
        if (maxPutVolume) maxPutVolume.innerHTML = formatMax(mPVol);

        if (activeView === 'chain' || activeView === 'oi') {
            renderTable(data.option_chain, data.spot?.last_price || 0);
        }
        if (activeView === 'history') {
            updateHistoryDropdown(data.option_chain);
        }
    }
}

function renderParticipantFormula(participantData) {
    if (!participantData) return;

    const callRatio = Number(participantData.call_ratio);
    const putRatio = Number(participantData.put_ratio);
    const setText = (element, value) => {
        if (element) element.textContent = value;
    };

    setText(
        participantBuySide,
        `${participantData.buying_side_text || participantData.buying_side || '--'} | OI ${formatNumber(participantData.buying_oi)} | Strike ${participantData.buying_strike || '--'}`
    );
    setText(
        participantSellSide,
        `${participantData.selling_side_text || participantData.selling_side || '--'} | OI ${formatNumber(participantData.selling_oi)} | Strike ${participantData.selling_strike || '--'}`
    );
    setText(
        participantMaxCallVolume,
        `${participantData.call_max_volume_strike || '--'} (${formatNumber(participantData.max_call_volume)})`
    );
    setText(
        participantMaxPutVolume,
        `${participantData.put_max_volume_strike || '--'} (${formatNumber(participantData.max_put_volume)})`
    );
    setText(
        participantCallCoiVolume,
        `${formatNumber(participantData.call_coi_at_max_volume)} / ${formatNumber(participantData.max_call_volume)} = ${formatDecimal(callRatio, 4)}`
    );
    setText(
        participantPutCoiVolume,
        `${formatNumber(participantData.put_coi_at_max_volume)} / ${formatNumber(participantData.max_put_volume)} = ${formatDecimal(putRatio, 4)}`
    );
    setText(participantCallOiMaxVolume, formatNumber(participantData.call_oi_at_max_volume));
    setText(participantPutOiMaxVolume, formatNumber(participantData.put_oi_at_max_volume));
}


function renderParticipantPieChart(participantData) {
    const canvas = document.getElementById('participantPieChart');
    if (!canvas || !participantData) return;

    const operatorOi = Number(participantData.operator_oi) || 0;
    const retailerOi = Number(participantData.retailer_oi) || 0;
    const colorForParticipant = (participant, alpha = 0.85) => {
        if (participantData.buying_side === participant) return `rgba(16, 185, 129, ${alpha})`;
        if (participantData.selling_side === participant) return `rgba(239, 68, 68, ${alpha})`;
        return `rgba(139, 148, 158, ${alpha})`;
    };
    const borderForParticipant = (participant) => {
        if (participantData.buying_side === participant) return '#10b981';
        if (participantData.selling_side === participant) return '#ef4444';
        return '#8b949e';
    };

    Chart.defaults.color = '#8B949E';
    Chart.defaults.font.family = "'Inter', sans-serif";

    const chartData = {
        labels: ['OPERATOR', 'RETAILER'],
        datasets: [{
            data: [operatorOi, retailerOi],
            backgroundColor: [colorForParticipant('OPERATOR'), colorForParticipant('RETAILER')],
            borderColor: [borderForParticipant('OPERATOR'), borderForParticipant('OPERATOR')],
            borderWidth: 1
        }]
    };

    if (participantPieChartInstance) {
        participantPieChartInstance.data = chartData;
        participantPieChartInstance.update('none');
        return;
    }

    participantPieChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'pie',
        data: chartData,
        plugins: [participantPieLabelsPlugin],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        usePointStyle: true,
                        padding: 20
                    }
                },
                title: {
                    display: true,
                    text: 'Operator / Retailer OI',
                    color: '#FFFFFF',
                    font: { size: 16, weight: 600 }
                },
                tooltip: {
                    callbacks: {
                        label: (context) => `${context.label}: ${formatNumber(context.raw)}`
                    }
                }
            }
        }
    });
}

const participantPieLabelsPlugin = {
    id: 'participantPieLabels',
    afterDatasetsDraw(chart) {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        if (!dataset || !meta?.data?.length) return;

        const ctx = chart.ctx;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.font = "700 12px 'Inter', sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        meta.data.forEach((arc, index) => {
            const value = Number(dataset.data[index]) || 0;
            if (value <= 0) return;

            const position = arc.tooltipPosition();
            ctx.fillText(chart.data.labels[index], position.x, position.y);
        });

        ctx.restore();
    }
};

function recordHistoricalData() {
    if (!currentDataSnapshot || !currentDataSnapshot.option_chain) return;

    const sheet = currentSheet;
    if (!coiHistory[sheet]) {
        coiHistory[sheet] = { timestamps: [], strikes: {} };
    }

    const now = new Date();
    const timeString = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    
    if (coiHistory[sheet].timestamps.length > 0) {
        const lastTime = coiHistory[sheet].timestamps[coiHistory[sheet].timestamps.length - 1];
        if (lastTime === timeString) return; // Prevent duplicate entries in same minute
    }

    coiHistory[sheet].timestamps.push(timeString);

    const chainData = currentDataSnapshot.option_chain;
    const currentStrikeData = {};

    Object.keys(chainData).forEach(key => {
        const item = chainData[key];
        const strike = item.Strike_Price.toString();
        if (!currentStrikeData[strike]) {
            currentStrikeData[strike] = { ce: null, pe: null };
        }
        if (item.instrumentType === 'CE') currentStrikeData[strike].ce = item.ch_OI || 0;
        if (item.instrumentType === 'PE') currentStrikeData[strike].pe = item.ch_OI || 0;
    });

    Object.keys(currentStrikeData).forEach(strike => {
        if (!coiHistory[sheet].strikes[strike]) {
            const nullArray = Array(coiHistory[sheet].timestamps.length - 1).fill(null);
            coiHistory[sheet].strikes[strike] = { ce: [...nullArray], pe: [...nullArray] };
        }
    });

    Object.keys(coiHistory[sheet].strikes).forEach(strike => {
        const dataForStrike = currentStrikeData[strike] || { ce: null, pe: null };
        coiHistory[sheet].strikes[strike].ce.push(dataForStrike.ce);
        coiHistory[sheet].strikes[strike].pe.push(dataForStrike.pe);
    });

    // COI Volume Tracker Logic
    const spotPrice = currentDataSnapshot.spot?.last_price || 0;
    const allStrikes = Object.values(chainData).map(item => item.Strike_Price);
    const uniqueStrikes = Array.from(new Set(allStrikes)).sort((a,b) => a - b);

    let atmIndex = -1;
    let minDiff = Infinity;
    uniqueStrikes.forEach((strike, index) => {
        const diff = Math.abs(strike - spotPrice);
        if (diff < minDiff) {
            minDiff = diff;
            atmIndex = index;
        }
    });

    if (atmIndex !== -1) {
        const start = Math.max(0, atmIndex - 2);
        const end = Math.min(uniqueStrikes.length - 1, atmIndex + 2);
        const fiveStrikes = uniqueStrikes.slice(start, end + 1);
        
        let sumCallOi = 0, sumCallVol = 0, sumPutOi = 0, sumPutVol = 0;
        
        fiveStrikes.forEach(strike => {
            const ceData = Object.values(chainData).find(item => item.Strike_Price === strike && item.instrumentType === 'CE');
            const peData = Object.values(chainData).find(item => item.Strike_Price === strike && item.instrumentType === 'PE');
            
            if (ceData) {
                sumCallOi += (ceData.OI || 0);
                sumCallVol += (ceData.Total_traded_volume || 0);
            }
            if (peData) {
                sumPutOi += (peData.OI || 0);
                sumPutVol += (peData.Total_traded_volume || 0);
            }
        });
        
        const callRatio = sumCallVol > 0 ? (sumCallOi / sumCallVol) : 0;
        const putRatio = sumPutVol > 0 ? (sumPutOi / sumPutVol) : 0;
        
        const coiVolumeVal = putRatio - callRatio;
        
        if (!coiVolumeHistory[sheet]) {
            coiVolumeHistory[sheet] = { timestamps: [], values: [] };
        }
        
        if (coiVolumeHistory[sheet].timestamps.length === 0 || coiVolumeHistory[sheet].timestamps[coiVolumeHistory[sheet].timestamps.length - 1] !== timeString) {
            coiVolumeHistory[sheet].timestamps.push(timeString);
            coiVolumeHistory[sheet].values.push(coiVolumeVal);
        }
    }

    if (activeView === 'history') {
        updateHistoryChart();
    }
    if (activeView === 'coiVolume') {
        updateCoiVolumeChart();
    }
}

function updateHistoryDropdown(chainData) {
    if (activeView !== 'history') return;
    
    const strikes = new Set();
    Object.values(chainData).forEach(item => strikes.add(item.Strike_Price));
    const sortedStrikes = Array.from(strikes).sort((a,b) => a - b);
    
    const updateSelect = (selector) => {
        if (!selector) return;
        const currentVal = selector.value;
        const currentOptions = Array.from(selector.options).map(o => o.value);
        
        const optionsChanged = currentOptions.length !== sortedStrikes.length || !currentOptions.every((val, index) => val == sortedStrikes[index]);
        
        if (optionsChanged || currentOptions.length === 0 || (currentOptions.length === 1 && currentOptions[0] === '')) {
            selector.innerHTML = '';
            sortedStrikes.forEach(strike => {
                const opt = document.createElement('option');
                opt.value = strike;
                opt.textContent = strike;
                selector.appendChild(opt);
            });
            
            if (currentVal && sortedStrikes.includes(Number(currentVal))) {
                selector.value = currentVal;
            } else if (sortedStrikes.length > 0) {
                if (selector.id === 'history-strike-selector-2' && sortedStrikes.length > 1) {
                    selector.value = sortedStrikes[Math.floor(sortedStrikes.length / 2) + 1];
                } else {
                    selector.value = sortedStrikes[Math.floor(sortedStrikes.length / 2)];
                }
            }
        }
    };
    
    updateSelect(historyStrikeSelector1);
    updateSelect(historyStrikeSelector2);
    
    updateHistoryChart();
}

if (historyStrikeSelector1) {
    historyStrikeSelector1.addEventListener('change', updateHistoryChart);
}
if (historyStrikeSelector2) {
    historyStrikeSelector2.addEventListener('change', updateHistoryChart);
}

if (futureHeatmapMetric) {
    futureHeatmapMetric.addEventListener('change', () => {
        if (activeView === 'futureStocks' || activeView === 'futureHeatmap') {
            renderFutureStocks(currentFutureStocksSnapshot);
        }
    });
}

if (futureHeatmapFilter) {
    futureHeatmapFilter.addEventListener('change', () => {
        if (activeView === 'futureStocks' || activeView === 'futureHeatmap') {
            renderFutureStocks(currentFutureStocksSnapshot);
        }
    });
}

if (futureUniverseFilter) {
    futureUniverseFilter.addEventListener('change', () => {
        if (activeView === 'futureStocks' || activeView === 'futureHeatmap') {
            renderFutureStocks(currentFutureStocksSnapshot);
        }
    });
}

if (futureHeatmapTrend) {
    futureHeatmapTrend.addEventListener('change', () => {
        if (activeView === 'futureStocks' || activeView === 'futureHeatmap') {
            renderFutureStocks(currentFutureStocksSnapshot);
        }
    });
}

function updateHistoryChart() {
    const sheet = currentSheet;
    if (!coiHistory[sheet]) return;
    const historyData = coiHistory[sheet];
    const labels = historyData.timestamps;
    
    // Dark theme settings
    Chart.defaults.color = '#8B949E';
    Chart.defaults.font.family = "'Inter', sans-serif";

    const renderChart = (strikeSelector, chartInstance, canvasId) => {
        if (!strikeSelector) return chartInstance;
        const strike = strikeSelector.value;
        if (!strike || !historyData.strikes[strike]) return chartInstance;

        const strikeData = historyData.strikes[strike];
        const ctx = document.getElementById(canvasId).getContext('2d');

        if (chartInstance) {
            chartInstance.data.labels = labels;
            chartInstance.data.datasets[0].data = strikeData.ce;
            chartInstance.data.datasets[1].data = strikeData.pe;
            chartInstance.data.datasets[0].label = `Call COI (${strike})`;
            chartInstance.data.datasets[1].label = `Put COI (${strike})`;
            chartInstance.options.plugins.title.text = `COI History for Strike ${strike}`;
            chartInstance.update();
            return chartInstance;
        } else {
            return new Chart(ctx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [
                        {
                            label: `Call COI (${strike})`,
                            data: strikeData.ce,
                            borderColor: '#ef4444',
                            backgroundColor: 'rgba(239, 68, 68, 0.1)',
                            borderWidth: 2,
                            tension: 0.3,
                            pointBackgroundColor: '#ef4444'
                        },
                        {
                            label: `Put COI (${strike})`,
                            data: strikeData.pe,
                            borderColor: '#10b981',
                            backgroundColor: 'rgba(16, 185, 129, 0.1)',
                            borderWidth: 2,
                            tension: 0.3,
                            pointBackgroundColor: '#10b981'
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        mode: 'index',
                        intersect: false,
                    },
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: {
                                usePointStyle: true,
                                padding: 20
                            }
                        },
                        tooltip: {
                            backgroundColor: 'rgba(11, 14, 20, 0.9)',
                            titleColor: '#fff',
                            bodyColor: '#fff',
                            borderColor: 'rgba(255,255,255,0.1)',
                            borderWidth: 1,
                            padding: 12
                        },
                        title: {
                            display: true,
                            text: `COI History for Strike ${strike}`,
                            color: '#FFFFFF',
                            font: { size: 16, weight: 600 }
                        }
                    },
                    scales: {
                        x: {
                            grid: {
                                color: 'rgba(255, 255, 255, 0.05)',
                                drawBorder: false
                            }
                        },
                        y: {
                            grid: {
                                color: 'rgba(255, 255, 255, 0.05)',
                                drawBorder: false
                            }
                        }
                    }
                }
            });
        }
    };

    historyChartInstance1 = renderChart(historyStrikeSelector1, historyChartInstance1, 'historyChart1');
    historyChartInstance2 = renderChart(historyStrikeSelector2, historyChartInstance2, 'historyChart2');
}

function updateCoiVolumeChart() {
    const sheet = currentSheet;
    
    if (!coiVolumeHistory[sheet]) return;
    
    const historyData = coiVolumeHistory[sheet];
    const labels = historyData.timestamps;
    const values = historyData.values;
    
    const backgroundColors = values.map(v => v >= 0 ? 'rgba(16, 185, 129, 0.8)' : 'rgba(239, 68, 68, 0.8)');
    const borderColors = values.map(v => v >= 0 ? '#10b981' : '#ef4444');
    
    const ctxCoiVolume = document.getElementById('coiVolumeChart').getContext('2d');
    
    Chart.defaults.color = '#8B949E';
    Chart.defaults.font.family = "'Inter', sans-serif";

    if (coiVolumeChartInstance) {
        coiVolumeChartInstance.data.labels = labels;
        coiVolumeChartInstance.data.datasets[0].data = values;
        coiVolumeChartInstance.data.datasets[0].backgroundColor = backgroundColors;
        coiVolumeChartInstance.data.datasets[0].borderColor = borderColors;
        coiVolumeChartInstance.update();
    } else {
        coiVolumeChartInstance = new Chart(ctxCoiVolume, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: `COI Volume (Put Ratio - Call Ratio)`,
                        data: values,
                        backgroundColor: backgroundColors,
                        borderColor: borderColors,
                        borderWidth: 1,
                        borderRadius: 4
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(11, 14, 20, 0.9)',
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        borderColor: 'rgba(255,255,255,0.1)',
                        borderWidth: 1,
                        padding: 12
                    },
                    title: {
                        display: true,
                        text: `5 ATM Strikes COI Volume (Put Ratio - Call Ratio)`,
                        color: '#FFFFFF',
                        font: { size: 16, weight: 600 }
                    }
                },
                scales: {
                    x: { grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false } },
                    y: { 
                        grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false },
                        border: { display: true, color: 'rgba(255, 255, 255, 0.2)' }
                    }
                }
            }
        });
    }
}

function getInterpretation(priceChange, oiChange, type) {
    if (priceChange > 0 && oiChange > 0) {
        return type === 'CE' ? 'CALL BUYING' : 'PUT BUYING';
    } else if (priceChange > 0 && oiChange < 0) {
        return 'SHORT COVERING';
    } else if (priceChange < 0 && oiChange < 0) {
        return 'LONG LIQUIDATION';
    } else if (priceChange < 0 && oiChange > 0) {
        return type === 'CE' ? 'CALL SELLING' : 'PUT SELLING';
    }
    return '';
}

function getTrendColor(trend, type) {
    if (type === 'CE') {
        if (trend.includes('BUYING') || trend.includes('SHORT COVERING')) return 'var(--positive)';
        if (trend.includes('SELLING') || trend.includes('LONG LIQUIDATION')) return 'var(--negative)';
    } else if (type === 'PE') {
        if (trend.includes('BUYING') || trend.includes('SHORT COVERING')) return 'var(--negative)';
        if (trend.includes('SELLING') || trend.includes('LONG LIQUIDATION')) return 'var(--positive)';
    }
    return 'inherit';
}

function renderTable(chainData, spotPrice) {
    tableBody.innerHTML = '';
    
    // Group by strike price
    const strikes = {};
    let ceOiVals = new Set(), ceChgOiVals = new Set(), ceVolVals = new Set();
    let peOiVals = new Set(), peChgOiVals = new Set(), peVolVals = new Set();
    
    Object.keys(chainData).forEach(key => {
        const item = chainData[key];
        const strike = item.Strike_Price;
        if (!strikes[strike]) strikes[strike] = { CE: null, PE: null };
        strikes[strike][item.instrumentType] = item;
        
        if (item.instrumentType === 'CE') {
            if(item.OI) ceOiVals.add(item.OI);
            if(item.ch_OI) ceChgOiVals.add(item.ch_OI);
            if(item.Total_traded_volume) ceVolVals.add(item.Total_traded_volume);
        } else if (item.instrumentType === 'PE') {
            if(item.OI) peOiVals.add(item.OI);
            if(item.ch_OI) peChgOiVals.add(item.ch_OI);
            if(item.Total_traded_volume) peVolVals.add(item.Total_traded_volume);
        }
    });

    const getTop2 = (set) => Array.from(set).filter(v => v > 0).sort((a, b) => b - a).slice(0, 2);
    
    const topCeOi = getTop2(ceOiVals);
    const topCeChgOi = getTop2(ceChgOiVals);
    const topCeVol = getTop2(ceVolVals);
    const topPeOi = getTop2(peOiVals);
    const topPeChgOi = getTop2(peChgOiVals);
    const topPeVol = getTop2(peVolVals);

    // Sort strikes
    const sortedStrikes = Object.keys(strikes).map(Number).sort((a, b) => a - b);
    
    // Find ATM strike
    let atmStrike = null;
    let minDiff = Infinity;
    sortedStrikes.forEach(strike => {
        const diff = Math.abs(strike - spotPrice);
        if (diff < minDiff) {
            minDiff = diff;
            atmStrike = strike;
        }
    });

    // Filter strikes based on selected count
    let strikesToRender = sortedStrikes;
    if (atmStrike !== null && currentStrikeCount !== 'all') {
        const totalToShow = parseInt(currentStrikeCount, 10);
        const half = Math.floor(totalToShow / 2);
        const atmIndex = sortedStrikes.indexOf(atmStrike);
        
        let start = Math.max(0, atmIndex - half);
        let end = Math.min(sortedStrikes.length - 1, atmIndex + half);
        strikesToRender = sortedStrikes.slice(start, end + 1);
    }
    
    strikesToRender.forEach(strike => {
        const ce = strikes[strike].CE || {};
        const pe = strikes[strike].PE || {};
        
        const tr = document.createElement('tr');
        
        // ITM Highlighting Logic
        const isCeItm = spotPrice > strike ? 'itm-call' : '';
        const isPeItm = spotPrice < strike ? 'itm-put' : '';
        const isAtm = strike === atmStrike ? 'atm-highlight' : '';

        const ceOiClass = topCeOi.includes(ce.OI) ? 'highlight-val' : '';
        const ceChgOiClass = topCeChgOi.includes(ce.ch_OI) ? 'highlight-val' : '';
        const ceVolClass = topCeVol.includes(ce.Total_traded_volume) ? 'highlight-val' : '';
        
        const peOiClass = topPeOi.includes(pe.OI) ? 'highlight-val' : '';
        const peChgOiClass = topPeChgOi.includes(pe.ch_OI) ? 'highlight-val' : '';
        const peVolClass = topPeVol.includes(pe.Total_traded_volume) ? 'highlight-val' : '';

        const ceInterp = getInterpretation(ce.LTP_Change || 0, ce.ch_OI || 0, 'CE');
        const peInterp = getInterpretation(pe.LTP_Change || 0, pe.ch_OI || 0, 'PE');
        const ceInterpColor = getTrendColor(ceInterp, 'CE');
        const peInterpColor = getTrendColor(peInterp, 'PE');

        tr.innerHTML = `
            <!-- CALLS -->
            <td class="${isCeItm}" style="color: ${ceInterpColor}; font-size: 0.75rem; font-weight: 600;">${ceInterp}</td>
            <td class="${isCeItm}">${formatDecimal(ce['Delta(Fut)'] || ce['Delta(Spot)'])}</td>
            <td class="${isCeItm} ${ceOiClass}">${formatNumber(ce.OI)}</td>
            <td class="${isCeItm} ${ceChgOiClass}">${formatNumber(ce.ch_OI)}</td>
            <td class="${isCeItm} ${ceVolClass}">${formatNumber(ce.Total_traded_volume)}</td>
            <td class="${isCeItm}">${formatDecimal(ce.LTP_Change)}</td>
            <td class="${isCeItm} call-color" style="font-weight: 600;">${formatDecimal(ce.LTP)}</td>
            <td class="${isCeItm}">${formatDecimal(ce['IV(Fut)'] || ce['IV(Spot)'])}</td>
            
            <!-- STRIKE -->
            <td class="strike-col ${isAtm}">${strike}</td>
            
            <!-- PUTS -->
            <td class="${isPeItm}">${formatDecimal(pe['IV(Fut)'] || pe['IV(Spot)'])}</td>
            <td class="${isPeItm} put-color" style="font-weight: 600;">${formatDecimal(pe.LTP)}</td>
            <td class="${isPeItm}">${formatDecimal(pe.LTP_Change)}</td>
            <td class="${isPeItm} ${peVolClass}">${formatNumber(pe.Total_traded_volume)}</td>
            <td class="${isPeItm} ${peChgOiClass}">${formatNumber(pe.ch_OI)}</td>
            <td class="${isPeItm} ${peOiClass}">${formatNumber(pe.OI)}</td>
            <td class="${isPeItm}">${formatDecimal(pe['Delta(Fut)'] || pe['Delta(Spot)'])}</td>
            <td class="${isPeItm}" style="color: ${peInterpColor}; font-size: 0.75rem; font-weight: 600;">${peInterp}</td>
        `;
        
        tableBody.appendChild(tr);
    });
    
    // Render charts
    renderCharts(strikesToRender, strikes, atmStrike);
}

function renderCharts(strikesToRender, strikes, atmStrike) {
    const labels = strikesToRender;
    const callOiData = strikesToRender.map(strike => strikes[strike].CE ? strikes[strike].CE.OI || 0 : 0);
    const putOiData = strikesToRender.map(strike => strikes[strike].PE ? strikes[strike].PE.OI || 0 : 0);
    
    const callChgOiData = strikesToRender.map(strike => strikes[strike].CE ? strikes[strike].CE.ch_OI || 0 : 0);
    const putChgOiData = strikesToRender.map(strike => strikes[strike].PE ? strikes[strike].PE.ch_OI || 0 : 0);

    // Dark theme settings
    Chart.defaults.color = '#8B949E';
    Chart.defaults.font.family = "'Inter', sans-serif";

    const commonOptions = {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
            mode: 'index',
            intersect: false,
        },
        plugins: {
            legend: {
                position: 'bottom',
                labels: {
                    usePointStyle: true,
                    padding: 20
                }
            },
            tooltip: {
                backgroundColor: 'rgba(11, 14, 20, 0.9)',
                titleColor: '#fff',
                bodyColor: '#fff',
                borderColor: 'rgba(255,255,255,0.1)',
                borderWidth: 1,
                padding: 12
            }
        },
        scales: {
            x: {
                grid: {
                    color: 'rgba(255, 255, 255, 0.05)',
                    drawBorder: false
                },
                ticks: {
                    maxRotation: 45,
                    minRotation: 45
                }
            },
            y: {
                grid: {
                    color: 'rgba(255, 255, 255, 0.05)',
                    drawBorder: false
                }
            }
        }
    };

    // Render OI Chart
    const ctxOi = document.getElementById('oiChart').getContext('2d');
    if (oiChartInstance) {
        oiChartInstance.data.labels = labels;
        oiChartInstance.data.datasets[0].data = callOiData;
        oiChartInstance.data.datasets[1].data = putOiData;
        oiChartInstance.update('none'); // Update without animation for smoother polling
    } else {
        oiChartInstance = new Chart(ctxOi, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Call OI',
                        data: callOiData,
                        backgroundColor: 'rgba(239, 68, 68, 0.6)', // var(--call-color) with opacity
                        borderColor: '#ef4444',
                        borderWidth: 1,
                        borderRadius: 4
                    },
                    {
                        label: 'Put OI',
                        data: putOiData,
                        backgroundColor: 'rgba(16, 185, 129, 0.6)', // var(--put-color) with opacity
                        borderColor: '#10b981',
                        borderWidth: 1,
                        borderRadius: 4
                    }
                ]
            },
            options: {
                ...commonOptions,
                plugins: {
                    ...commonOptions.plugins,
                    title: {
                        display: true,
                        text: 'Open Interest (OI)',
                        color: '#FFFFFF',
                        font: { size: 16, weight: 600 }
                    }
                }
            }
        });
    }

    // Render Change in OI Chart
    const ctxChgOi = document.getElementById('chgOiChart').getContext('2d');
    if (chgOiChartInstance) {
        chgOiChartInstance.data.labels = labels;
        chgOiChartInstance.data.datasets[0].data = callChgOiData;
        chgOiChartInstance.data.datasets[1].data = putChgOiData;
        chgOiChartInstance.update('none'); // Update without animation
    } else {
        chgOiChartInstance = new Chart(ctxChgOi, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Call Chg OI',
                        data: callChgOiData,
                        backgroundColor: 'rgba(239, 68, 68, 0.8)',
                        borderColor: '#ef4444',
                        borderWidth: 1,
                        borderRadius: 4
                    },
                    {
                        label: 'Put Chg OI',
                        data: putChgOiData,
                        backgroundColor: 'rgba(16, 185, 129, 0.8)',
                        borderColor: '#10b981',
                        borderWidth: 1,
                        borderRadius: 4
                    }
                ]
            },
            options: {
                ...commonOptions,
                plugins: {
                    ...commonOptions.plugins,
                    title: {
                        display: true,
                        text: 'Change in Open Interest (Chg OI)',
                        color: '#FFFFFF',
                        font: { size: 16, weight: 600 }
                    }
                }
            }
        });
    }
}

function renderFutureStocks(data) {
    if (!futureStocksBody) return;

    const records = Array.isArray(data?.records) ? data.records : [];
    const updatedAt = data?.last_updated ? new Date(data.last_updated) : null;

    if (futureStocksUpdated) {
        futureStocksUpdated.textContent = updatedAt && !isNaN(updatedAt)
            ? `Last update: ${updatedAt.toLocaleTimeString()} (${records.length} rows)`
            : `Last update: -- (${records.length} rows)`;
    }

    if (!records.length) {
        futureStocksBody.innerHTML = '<tr><td colspan="9" class="empty-cell">Waiting for websocket data...</td></tr>';
        if (futureHeatmap) {
            futureHeatmap.innerHTML = '<div class="empty-cell">Waiting for websocket data...</div>';
        }
        return;
    }

    const preparedRecords = prepareFutureStockRecords(records);
    const visibleRecords = getVisibleFutureStockRecords(preparedRecords);
    renderFutureStockHeatmap(preparedRecords, visibleRecords);

    const sortedRecords = [...visibleRecords];
    futureStocksBody.innerHTML = '';

    if (!sortedRecords.length) {
        futureStocksBody.innerHTML = '<tr><td colspan="9" class="empty-cell">No futures match this filter</td></tr>';
        return;
    }

    sortedRecords.forEach(row => {
        const ltp = row.ltp;
        const close = row.close;
        const chOi = row.chOi;
        const priceClass = !isNaN(ltp) && !isNaN(close) && ltp > close ? 'positive' : (!isNaN(ltp) && !isNaN(close) && ltp < close ? 'negative' : '');
        const oiClass = !isNaN(chOi) && chOi > 0 ? 'positive' : (!isNaN(chOi) && chOi < 0 ? 'negative' : '');
        const trendClass = row.trend ? row.trend.toLowerCase().replace(/\s+/g, '-') : 'neutral';

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="symbol-cell">${row.symbol || '--'}</td>
            <td class="${priceClass}">${formatDecimal(row.ltp)}</td>
            <td>${formatNumber(row.oi)}</td>
            <td class="${oiClass}">${formatNumber(row.chOi)}</td>
            <td><span class="trend-badge trend-${trendClass}">${row.trend || '--'}</span></td>
            <td>${formatDecimal(row.open)}</td>
            <td>${formatDecimal(row.high)}</td>
            <td>${formatDecimal(row.low)}</td>
            <td>${formatDecimal(row.close)}</td>
        `;
        futureStocksBody.appendChild(tr);
    });
}

function prepareFutureStockRecords(records) {
    return records.map(row => {
        const ltp = Number(row.LTP);
        const close = Number(row.Close);
        const open = Number(row.Open);
        const high = Number(row.High);
        const low = Number(row.Low);
        const oi = Number(row.Oi);
        const chOi = Number(row.ch_OI);
        const priceChange = !isNaN(ltp) && !isNaN(close) ? ltp - close : null;
        const priceChangePct = priceChange !== null && close ? (priceChange / close) * 100 : null;
        const trend = row.Trend || getFutureStockTrend(priceChange, chOi);

        return {
            symbol: row.symbol || '',
            is_future: !!row.is_future,
            ltp,
            close,
            open,
            high,
            low,
            oi,
            chOi,
            priceChange,
            priceChangePct,
            trend
        };
    });
}

function getFutureStockTrend(priceChange, chOi) {
    const price = Number(priceChange);
    const oiChange = Number(chOi);

    if (isNaN(price) || isNaN(oiChange) || price === 0 || oiChange === 0) return null;
    if (price > 0 && oiChange > 0) return 'LONG BUILDUP';
    if (price < 0 && oiChange < 0) return 'LONG LIQUIDATION';
    if (price > 0 && oiChange < 0) return 'SHORT COVERING';
    if (price < 0 && oiChange > 0) return 'SHORT BUILDUP';
    return null;
}

function getVisibleFutureStockRecords(records) {
    const mode = futureHeatmapFilter?.value || 'positiveFirst';
    const universe = futureUniverseFilter?.value || 'all';
    const trendFilter = futureHeatmapTrend?.value || 'all';
    const withMove = records.filter(row => {
        if (!row.symbol) return false;
        
        // Enforce that ONLY Future stocks (using the backend flag) are shown in this section
        if (!row.is_future) return false;
        
        const baseSymbol = getFutureBaseSymbol(row.symbol);
        if (universe === 'nifty50' && !NIFTY_50_SYMBOLS.has(baseSymbol)) return false;
        if (universe === 'fnoStocks' && INDEX_FUTURE_SYMBOLS.has(baseSymbol)) return false;
        if (trendFilter !== 'all' && row.trend !== trendFilter) return false;
        return true;
    });

    if (mode === 'gainers') {
        return withMove
            .filter(row => Number(row.priceChange) > 0)
            .sort((a, b) => (b.priceChangePct || 0) - (a.priceChangePct || 0));
    }

    if (mode === 'losers') {
        return withMove
            .filter(row => Number(row.priceChange) < 0)
            .sort((a, b) => (a.priceChangePct || 0) - (b.priceChangePct || 0));
    }

    if (mode === 'strongest') {
        return withMove
            .sort((a, b) => Math.abs(Number(b.priceChangePct) || 0) - Math.abs(Number(a.priceChangePct) || 0));
    }

    return withMove.sort((a, b) => {
        const aSign = Number(a.priceChange) > 0 ? 0 : (Number(a.priceChange) < 0 ? 2 : 1);
        const bSign = Number(b.priceChange) > 0 ? 0 : (Number(b.priceChange) < 0 ? 2 : 1);
        if (aSign !== bSign) return aSign - bSign;
        return (b.priceChangePct || 0) - (a.priceChangePct || 0);
    });
}

function getFutureBaseSymbol(symbol) {
    return String(symbol || '').replace(/\d{2}[A-Z0-9]+FUT$/i, '');
}

function isFnoFutureSymbol(symbol) {
    return /\d{2}[A-Z0-9]+FUT$/i.test(String(symbol || ''));
}

function renderFutureStockHeatmap(records, visibleRecords) {
    if (!futureHeatmap) return;

    const validRecords = records.filter(row => row.symbol && row.is_future);
    if (!validRecords.length) {
        futureHeatmap.innerHTML = '<div class="empty-cell">Waiting for websocket data...</div>';
        return;
    }

    const summaryRecords = Array.isArray(visibleRecords) ? visibleRecords : validRecords;
    const advancers = summaryRecords.filter(row => Number(row.priceChange) > 0).length;
    const decliners = summaryRecords.filter(row => Number(row.priceChange) < 0).length;
    const topGainer = [...summaryRecords].sort((a, b) => (b.priceChangePct || -Infinity) - (a.priceChangePct || -Infinity))[0];
    const topLoser = [...summaryRecords].sort((a, b) => (a.priceChangePct || Infinity) - (b.priceChangePct || Infinity))[0];

    if (futureAdvancers) futureAdvancers.textContent = advancers;
    if (futureDecliners) futureDecliners.textContent = decliners;
    if (futureTopGainer) futureTopGainer.textContent = topGainer ? `${topGainer.symbol} ${formatSignedPercent(topGainer.priceChangePct)}` : '--';
    if (futureTopLoser) futureTopLoser.textContent = topLoser ? `${topLoser.symbol} ${formatSignedPercent(topLoser.priceChangePct)}` : '--';

    const metric = futureHeatmapMetric?.value || 'priceChangePct';
    const metricConfig = {
        priceChangePct: { key: 'priceChangePct', label: 'Price %', signed: true, colorBy: 'priceChangePct' },
        chOi: { key: 'chOi', label: 'Chg OI', signed: true, colorBy: 'chOi' },
        oi: { key: 'oi', label: 'OI', signed: false, colorBy: 'priceChangePct' }
    }[metric];

    const valueKey = metricConfig.key;
    const heatKey = metricConfig.colorBy;
    const heatMax = Math.max(...validRecords.map(row => Math.abs(Number(row[heatKey]) || 0)), 1);
    const sizeMax = Math.max(...validRecords.map(row => Math.abs(Number(row.oi) || 0)), 1);
    const sortedRecords = Array.isArray(visibleRecords) ? visibleRecords : getVisibleFutureStockRecords(validRecords);

    futureHeatmap.innerHTML = '';
    
    // Ensure dynamic grid layout is explicitly set to wrap tiles
    if (activeView === 'futureHeatmap') {
        futureHeatmap.style.display = 'grid';
    } else {
        futureHeatmap.style.display = 'none';
    }
    futureHeatmap.style.gridTemplateColumns = 'repeat(auto-fill, minmax(140px, 1fr))';
    futureHeatmap.style.gridAutoRows = '60px';
    futureHeatmap.style.gap = '10px';

    if (!sortedRecords.length) {
        futureHeatmap.innerHTML = '<div class="empty-cell">No futures match this filter</div>';
        return;
    }

    sortedRecords.forEach(row => {
        const heatValue = Number(row[heatKey]) || 0;
        const intensity = Math.min(Math.abs(heatValue) / heatMax, 1);
        const alpha = 0.18 + (intensity * 0.64);
        const isPositive = heatValue >= 0;
        const oiWeight = Math.min(Math.abs(Number(row.oi) || 0) / sizeMax, 1);
        const minRows = 2 + Math.round(oiWeight * 2);
        const tile = document.createElement('div');
        const value = Number(row[valueKey]);

        tile.className = `future-heatmap-tile ${isPositive ? 'gain' : 'loss'}`;
        tile.style.background = isPositive
            ? `rgba(16, 185, 129, ${alpha})`
            : `rgba(239, 68, 68, ${alpha})`;
        tile.style.gridRow = `span ${minRows}`;
        tile.style.display = 'flex';
        tile.style.flexDirection = 'column';
        tile.style.justifyContent = 'center';
        tile.style.alignItems = 'center';
        tile.style.borderRadius = '8px';
        tile.style.padding = '8px';
        tile.style.color = '#fff';
        tile.style.boxSizing = 'border-box';
        tile.title = `${row.symbol} | ${row.trend || 'No trend'} | LTP ${formatDecimal(row.ltp)} | Price ${formatSignedPercent(row.priceChangePct)} | Chg OI ${formatNumber(row.chOi)} | OI ${formatNumber(row.oi)}`;

        tile.innerHTML = `
            <span class="heatmap-symbol">${row.symbol}</span>
            <span class="heatmap-value">${formatHeatmapMetric(value, metricConfig)}</span>
            <span class="heatmap-meta">LTP ${formatDecimal(row.ltp)}</span>
        `;

        futureHeatmap.appendChild(tile);
    });
}

function formatSignedPercent(value) {
    if (value === null || value === undefined || isNaN(value)) return '--';
    const sign = Number(value) > 0 ? '+' : '';
    return `${sign}${Number(value).toFixed(2)}%`;
}

function formatHeatmapMetric(value, config) {
    if (value === null || value === undefined || isNaN(value)) return '--';
    if (config.key === 'priceChangePct') return formatSignedPercent(value);
    if (config.signed && Number(value) > 0) return `+${formatNumber(value)}`;
    return formatNumber(value);
}

// Toggle logic
const btnChain = document.getElementById('toggle-chain');
const btnParticipant = document.getElementById('toggle-participant');
const btnOi = document.getElementById('toggle-oi');
const btnHistory = document.getElementById('toggle-history');
const btnCoiVolume = document.getElementById('toggle-coi-volume');
const btnFutureStocks = document.getElementById('toggle-future-stocks');
const btnFutureHeatmap = document.getElementById('toggle-future-heatmap');

const secChain = document.getElementById('chain-section');
const secParticipantChart = document.getElementById('participant-chart-section');
const secCharts = document.getElementById('charts-section');
const conOi = document.getElementById('oi-chart-container');
const conCoi = document.getElementById('coi-chart-container');
const secHistory = document.getElementById('history-section');
const secCoiVolume = document.getElementById('coi-volume-section');
const secFutureStocks = document.getElementById('future-stocks-section');
const futureStocksTableContainer = document.querySelector('#future-stocks-section .table-container');
const secMarketSummary = document.querySelector('.summary-cards');
const secOiSummaries = document.querySelectorAll('.oi-summary');

function updateView(newView) {
    activeView = newView;
    // Remove active class from all
    if (btnChain) btnChain.classList.remove('active');
    if (btnParticipant) btnParticipant.classList.remove('active');
    if (btnOi) btnOi.classList.remove('active');
    if (btnHistory) btnHistory.classList.remove('active');
    if (btnCoiVolume) btnCoiVolume.classList.remove('active');
    if (btnFutureStocks) btnFutureStocks.classList.remove('active');
    if (btnFutureHeatmap) btnFutureHeatmap.classList.remove('active');
    
    // Hide all
    if (secChain) secChain.style.display = 'none';
    if (secParticipantChart) secParticipantChart.style.display = 'none';
    if (secCharts) secCharts.style.display = 'none';
    if (conOi) conOi.style.display = 'none';
    if (conCoi) conCoi.style.display = 'none';
    if (secHistory) secHistory.style.display = 'none';
    if (secCoiVolume) secCoiVolume.style.display = 'none';
    if (secFutureStocks) secFutureStocks.style.display = 'none';

    const hideSummaries = ['futureStocks', 'futureHeatmap', 'oi', 'history', 'coiVolume'].includes(activeView);
    if (secMarketSummary) secMarketSummary.style.display = hideSummaries ? 'none' : '';
    if (secOiSummaries) secOiSummaries.forEach(el => el.style.display = hideSummaries ? 'none' : '');

    // Show active
    if (activeView === 'chain') {
        if (btnChain) btnChain.classList.add('active');
        if (secChain) secChain.style.display = 'block';
        if (currentDataSnapshot && currentDataSnapshot.option_chain) {
            renderTable(currentDataSnapshot.option_chain, currentDataSnapshot.spot?.last_price || 0);
        }
    } else if (activeView === 'participant') {
        if (btnParticipant) btnParticipant.classList.add('active');
        if (secParticipantChart) secParticipantChart.style.display = 'grid';
    } else if (activeView === 'oi') {
        if (btnOi) btnOi.classList.add('active');
        if (secCharts) secCharts.style.display = 'flex';
        if (conOi) conOi.style.display = 'block';
        if (conCoi) conCoi.style.display = 'block';
    } else if (activeView === 'history') {
        if (btnHistory) btnHistory.classList.add('active');
        if (secHistory) secHistory.style.display = 'block';
        if (currentDataSnapshot && currentDataSnapshot.option_chain) {
            updateHistoryDropdown(currentDataSnapshot.option_chain);
        }
    } else if (activeView === 'coiVolume') {
        if (btnCoiVolume) btnCoiVolume.classList.add('active');
        if (secCoiVolume) secCoiVolume.style.display = 'block';
        updateCoiVolumeChart();
    } else if (activeView === 'futureStocks') {
        if (btnFutureStocks) btnFutureStocks.classList.add('active');
        if (secFutureStocks) secFutureStocks.style.display = 'block';
        if (futureHeatmapSummary) futureHeatmapSummary.style.display = 'none';
        if (futureHeatmap) futureHeatmap.style.display = 'none';
        if (futureStocksTableContainer) futureStocksTableContainer.style.display = 'block';
        renderFutureStocks(currentFutureStocksSnapshot);
    } else if (activeView === 'futureHeatmap') {
        if (btnFutureHeatmap) btnFutureHeatmap.classList.add('active');
        if (secFutureStocks) secFutureStocks.style.display = 'block';
        if (futureHeatmapSummary) futureHeatmapSummary.style.display = 'flex';
        if (futureHeatmap) futureHeatmap.style.display = 'grid';
        if (futureStocksTableContainer) futureStocksTableContainer.style.display = 'none';
        renderFutureStocks(currentFutureStocksSnapshot);
    }
}

if (btnChain) btnChain.addEventListener('click', () => updateView('chain'));
if (btnParticipant) btnParticipant.addEventListener('click', () => updateView('participant'));
if (btnOi) btnOi.addEventListener('click', () => updateView('oi'));
if (btnHistory) btnHistory.addEventListener('click', () => updateView('history'));
if (btnCoiVolume) btnCoiVolume.addEventListener('click', () => updateView('coiVolume'));
if (btnFutureStocks) btnFutureStocks.addEventListener('click', () => updateView('futureStocks'));
if (btnFutureHeatmap) btnFutureHeatmap.addEventListener('click', () => updateView('futureHeatmap'));

// Initialize default view
updateView('chain');

// Initial fetch and start polling every 1 second
fetchData();
fetchFutureStocks();
setInterval(fetchData, 1000);
setInterval(fetchFutureStocks, 1000);
