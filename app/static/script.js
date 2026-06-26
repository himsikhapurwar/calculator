// Quantum Slate Client Logic - Inputs, Web Audio clicks, Canvas plotting, REST calls

document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const calcDisplay = document.getElementById('calc-display');
    const exprPreview = document.getElementById('expression-preview');
    const calcStatus = document.getElementById('calc-status');
    const soundToggle = document.getElementById('sound-toggle');
    const footerTime = document.getElementById('footer-time');
    const footerLog = document.getElementById('footer-log');

    // Keypads
    const basicKeypad = document.getElementById('basic-keypad');
    const scientificKeypad = document.getElementById('scientific-keypad');
    const calculusKeypad = document.getElementById('calculus-keypad');

    // Canvas
    const canvas = document.getElementById('graph-canvas');
    const canvasLoader = document.getElementById('canvas-loader');
    const plotXmin = document.getElementById('plot-xmin');
    const plotXmax = document.getElementById('plot-xmax');
    const graphExpr = document.getElementById('graph-expr');
    const btnDraw = document.getElementById('btn-draw');

    // Solver
    const solveEq = document.getElementById('solve-eq');
    const solveVar = document.getElementById('solve-var');
    const btnSolve = document.getElementById('btn-solve');
    const solverResultsBox = document.getElementById('solver-results-box');

    // History
    const historyContainer = document.getElementById('history-container');
    const btnClearHistory = document.getElementById('btn-clear-history');

    // State Variables
    let soundEnabled = true;
    let audioCtx = null;
    let calculationHistory = JSON.parse(localStorage.getItem('qs_history') || '[]');

    // Initialize UI Clock
    updateClock();
    setInterval(updateClock, 1000);

    // Initial load and focus
    renderHistory();
    calcDisplay.focus();

    // Focus input field when clicking anywhere in the display container
    document.querySelector('.display-container').addEventListener('click', () => {
        calcDisplay.focus();
    });

    // Global keyboard interceptor to focus the calculator input when typing math characters
    document.addEventListener('keydown', (e) => {
        const active = document.activeElement;
        // Avoid intercepting if typing in equation solver or graph inputs
        if (active === solveEq || active === solveVar || active === graphExpr || active === plotXmin || active === plotXmax) {
            return;
        }

        const isMathKey = /^[0-9.+\-*/^()x,e]$/i.test(e.key);
        if (isMathKey || e.key === 'Backspace' || e.key === 'Delete') {
            if (active !== calcDisplay) {
                // Focus and ensure cursor is at the end
                calcDisplay.focus();
                const len = calcDisplay.value.length;
                calcDisplay.setSelectionRange(len, len);
            }
        }
    });

    // -------------------------------------------------------------
    // Audio Click Synthesizer (Web Audio API)
    // -------------------------------------------------------------
    function playClick() {
        if (!soundEnabled) return;
        try {
            if (!audioCtx) {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            }
            if (audioCtx.state === 'suspended') {
                audioCtx.resume();
            }

            // Create click sound (fast decaying high frequency + noise)
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();

            osc.connect(gain);
            gain.connect(audioCtx.destination);

            // Frequency sweep for mechanical "tick"
            osc.frequency.setValueAtTime(1200, audioCtx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(150, audioCtx.currentTime + 0.04);

            gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);

            osc.type = 'triangle';
            osc.start();
            osc.stop(audioCtx.currentTime + 0.05);
        } catch (e) {
            console.error('Audio synthesis failed:', e);
        }
    }

    // Toggle Audio
    soundToggle.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        const iconOn = soundToggle.querySelector('.icon-on');
        const iconOff = soundToggle.querySelector('.icon-off');
        if (soundEnabled) {
            iconOn.classList.remove('hidden');
            iconOff.classList.add('hidden');
            showStatus('AUDIO_FEEDBACK: ENABLED');
        } else {
            iconOn.classList.add('hidden');
            iconOff.classList.remove('hidden');
            showStatus('AUDIO_FEEDBACK: MUTED');
        }
    });

    // -------------------------------------------------------------
    // Tab Navigation Logic
    // -------------------------------------------------------------
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            playClick();
            const tabId = btn.dataset.tab;

            tabBtns.forEach(b => b.classList.remove('active'));
            tabPanes.forEach(p => p.classList.remove('active'));

            btn.classList.add('active');
            document.getElementById(`pane-${tabId}`).classList.add('active');
            showStatus(`VIEWPORT: ${tabId.toUpperCase()}_PANEL`);

            // Re-render canvas if graphing tab is shown
            if (tabId === 'graph') {
                setTimeout(drawPlot, 50);
            }
        });
    });

    // -------------------------------------------------------------
    // Calculator Modes Switching
    // -------------------------------------------------------------
    const modeBtns = document.querySelectorAll('.mode-btn');
    modeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            playClick();
            const mode = btn.dataset.mode;

            modeBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            if (mode === 'basic') {
                scientificKeypad.classList.add('hidden');
                calculusKeypad.classList.add('hidden');
            } else if (mode === 'scientific') {
                scientificKeypad.classList.remove('hidden');
                calculusKeypad.classList.add('hidden');
            } else if (mode === 'calculus') {
                scientificKeypad.classList.add('hidden');
                calculusKeypad.classList.remove('hidden');
            }
            showStatus(`CALCULATOR_MODE: ${mode.toUpperCase()}`);
        });
    });

    // -------------------------------------------------------------
    // Calculator Input Operations
    // -------------------------------------------------------------
    // Click on keypad keys
    document.querySelectorAll('.key').forEach(key => {
        key.addEventListener('click', () => {
            playClick();
            const val = key.dataset.val;
            const action = key.dataset.action;

            if (val !== undefined) {
                insertAtCursor(val);
            } else if (action === 'clear') {
                clearDisplay();
            } else if (action === 'backspace') {
                backspaceDisplay();
            }
        });
    });

    // Handle Keyboard input
    calcDisplay.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            evaluateExpression();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            clearDisplay();
        }
    });

    function insertAtCursor(text) {
        const startPos = calcDisplay.selectionStart;
        const endPos = calcDisplay.selectionEnd;
        const val = calcDisplay.value;
        calcDisplay.value = val.substring(0, startPos) + text + val.substring(endPos);
        calcDisplay.focus();
        // Shift cursor post insertion
        const nextCursor = startPos + text.length;
        calcDisplay.setSelectionRange(nextCursor, nextCursor);
    }

    function clearDisplay() {
        calcDisplay.value = '';
        exprPreview.innerText = '';
        calcDisplay.focus();
    }

    function backspaceDisplay() {
        const startPos = calcDisplay.selectionStart;
        const endPos = calcDisplay.selectionEnd;
        const val = calcDisplay.value;

        if (startPos !== endPos) {
            // Delete selection
            calcDisplay.value = val.substring(0, startPos) + val.substring(endPos);
            calcDisplay.setSelectionRange(startPos, startPos);
        } else if (startPos > 0) {
            // Delete one character behind cursor
            calcDisplay.value = val.substring(0, startPos - 1) + val.substring(startPos);
            calcDisplay.setSelectionRange(startPos - 1, startPos - 1);
        }
        calcDisplay.focus();
    }

    // -------------------------------------------------------------
    // API Integrations
    // -------------------------------------------------------------
    
    // Evaluate main calculator input
    document.getElementById('btn-eval').addEventListener('click', () => {
        playClick();
        evaluateExpression();
    });

    async function evaluateExpression() {
        const expr = calcDisplay.value.trim();
        if (!expr) return;

        showIndicator(true, 'CALCULATING...');
        try {
            const response = await fetch('/api/calculate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ expression: expr })
            });
            const data = await response.json();

            showIndicator(false);
            if (data.status === 'success') {
                exprPreview.innerText = expr + ' =';
                calcDisplay.value = data.result;
                
                // Add to history
                addHistoryItem(expr, data.result);
                showStatus('CALCULATION: COMPLETE');
            } else {
                calcStatus.innerText = 'ERROR';
                exprPreview.innerText = expr;
                showStatus(`CALCULATION FAILED: ${data.message}`);
                alert(`Math Engine Error:\n${data.message}`);
            }
        } catch (err) {
            showIndicator(false);
            showStatus('CONNECTION ERROR');
            alert('Could not communicate with SymPy math server.');
        }
    }

    // Solve equations
    btnSolve.addEventListener('click', async () => {
        playClick();
        const eq = solveEq.value.trim();
        const variable = solveVar.value.trim() || 'x';

        if (!eq) {
            alert('Please enter an equation to solve.');
            return;
        }

        solverResultsBox.innerHTML = `<div class="terminal-prompt">&gt; SOLVING FOR ${variable.toUpperCase()}...</div>`;

        try {
            const response = await fetch('/api/solve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ equation: eq, variable: variable })
            });
            const data = await response.json();

            if (data.status === 'success') {
                let html = `<div class="terminal-prompt">&gt; EQUATION: ${data.equation_parsed}</div>`;
                html += `<div class="terminal-prompt">&gt; SOLVING FOR: ${data.variable}</div>`;
                
                if (data.solutions.length === 0) {
                    html += `<div class="terminal-prompt" style="color: var(--accent-red);">&gt; NO SOLUTIONS FOUND (OR CANNOT REPRESENT SYMBOLICALLY)</div>`;
                } else {
                    html += `<div class="terminal-prompt" style="color: var(--accent-cyan); font-weight: bold;">&gt; SOLUTIONS:</div>`;
                    data.solutions.forEach((sol, i) => {
                        html += `<div class="solver-sol-item">[${i + 1}] <span>${sol}</span></div>`;
                    });
                }
                solverResultsBox.innerHTML = html;
                showStatus('SOLVER: SUCCESS');
            } else {
                solverResultsBox.innerHTML = `<div class="terminal-prompt" style="color: var(--accent-red);">&gt; ERROR: ${data.message}</div>`;
                showStatus('SOLVER: ERROR');
            }
        } catch (err) {
            solverResultsBox.innerHTML = `<div class="terminal-prompt" style="color: var(--accent-red);">&gt; SERVER CONNECTION FAILED</div>`;
        }
    });

    // Plot functions
    btnDraw.addEventListener('click', () => {
        playClick();
        drawPlot();
    });

    async function drawPlot() {
        const expr = graphExpr.value.trim();
        const xmin = parseFloat(plotXmin.value);
        const xmax = parseFloat(plotXmax.value);

        if (!expr) {
            alert('Please enter a function of x.');
            return;
        }
        if (isNaN(xmin) || isNaN(xmax) || xmin >= xmax) {
            alert('Please enter a valid range where x min is less than x max.');
            return;
        }

        canvasLoader.classList.remove('hidden');
        showStatus('RENDERING_GRAPH...');

        try {
            const response = await fetch('/api/plot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    expression: expr,
                    x_min: xmin,
                    x_max: xmax,
                    points: 300
                })
            });
            const data = await response.json();
            canvasLoader.classList.add('hidden');

            if (data.status === 'success') {
                renderPlotOnCanvas(data.points, xmin, xmax);
                showStatus('GRAPH: PLOTTED');
            } else {
                showStatus(`PLOT ERROR: ${data.message}`);
                alert(`Plot Engine Error:\n${data.message}`);
            }
        } catch (err) {
            canvasLoader.classList.add('hidden');
            showStatus('PLOT SERVER ERROR');
            alert('Communication with plotting backend failed.');
        }
    }

    // -------------------------------------------------------------
    // Canvas Graph Drawing
    // -------------------------------------------------------------
    function renderPlotOnCanvas(points, xmin, xmax) {
        // Handle canvas sizing for resolution
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * window.devicePixelRatio;
        canvas.height = rect.height * window.devicePixelRatio;

        const ctx = canvas.getContext('2d');
        ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

        const width = rect.width;
        const height = rect.height;

        ctx.clearRect(0, 0, width, height);

        // Find min/max Y to fit screen
        if (points.length === 0) {
            ctx.fillStyle = '#78909c';
            ctx.font = '12px Share Tech Mono';
            ctx.fillText('NO DATA POINTS TO PLOT', width / 2 - 80, height / 2);
            return;
        }

        let ymin = Math.min(...points.map(p => p.y));
        let ymax = Math.max(...points.map(p => p.y));

        // Avoid division by zero if flat line
        if (ymin === ymax) {
            ymin -= 1;
            ymax += 1;
        }

        // Add padding to margins
        const yRange = ymax - ymin;
        ymin -= yRange * 0.1;
        ymax += yRange * 0.1;

        // Coordinate scaling helpers
        function getScreenX(xVal) {
            return ((xVal - xmin) / (xmax - xmin)) * width;
        }
        function getScreenY(yVal) {
            return height - ((yVal - ymin) / (ymax - ymin)) * height;
        }

        // Draw background grid lines
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.05)';
        ctx.lineWidth = 1;

        // Vertical Grid lines (X)
        const xStep = (xmax - xmin) / 10;
        for (let i = 0; i <= 10; i++) {
            const xVal = xmin + i * xStep;
            const screenX = getScreenX(xVal);
            ctx.beginPath();
            ctx.moveTo(screenX, 0);
            ctx.lineTo(screenX, height);
            ctx.stroke();

            // Label
            ctx.fillStyle = 'rgba(120, 144, 156, 0.4)';
            ctx.font = '9px Share Tech Mono';
            ctx.fillText(xVal.toFixed(1), screenX + 2, height - 6);
        }

        // Horizontal Grid lines (Y)
        const yStep = (ymax - ymin) / 6;
        for (let i = 0; i <= 6; i++) {
            const yVal = ymin + i * yStep;
            const screenY = getScreenY(yVal);
            ctx.beginPath();
            ctx.moveTo(0, screenY);
            ctx.lineTo(width, screenY);
            ctx.stroke();

            // Label
            ctx.fillStyle = 'rgba(120, 144, 156, 0.4)';
            ctx.font = '9px Share Tech Mono';
            ctx.fillText(yVal.toFixed(1), 6, screenY - 2);
        }

        // Draw Axes (X-axis and Y-axis if visible in current range)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.lineWidth = 1.5;

        // X-axis (where y = 0)
        if (ymin <= 0 && ymax >= 0) {
            const xAxisY = getScreenY(0);
            ctx.beginPath();
            ctx.moveTo(0, xAxisY);
            ctx.lineTo(width, xAxisY);
            ctx.stroke();
        }

        // Y-axis (where x = 0)
        if (xmin <= 0 && xmax >= 0) {
            const yAxisX = getScreenX(0);
            ctx.beginPath();
            ctx.moveTo(yAxisX, 0);
            ctx.lineTo(yAxisX, height);
            ctx.stroke();
        }

        // DRAW FUNCTION GRAPH (glowing cyan line)
        ctx.beginPath();
        let started = false;

        points.forEach(pt => {
            const screenX = getScreenX(pt.x);
            const screenY = getScreenY(pt.y);

            if (!started) {
                ctx.moveTo(screenX, screenY);
                started = true;
            } else {
                ctx.lineTo(screenX, screenY);
            }
        });

        // Set path style with GLOW effects
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = 'rgba(0, 229, 255, 0.5)';
        ctx.shadowBlur = 8;
        ctx.stroke();

        // Reset shadow for subsequent draws
        ctx.shadowBlur = 0;
    }

    // Adjust canvas size on window resize
    window.addEventListener('resize', () => {
        if (document.querySelector('.tab-btn[data-tab="graph"]').classList.contains('active')) {
            drawPlot();
        }
    });

    // -------------------------------------------------------------
    // History Tape Management
    // -------------------------------------------------------------
    function addHistoryItem(expr, result) {
        // Prevent duplicate consecutive items
        if (calculationHistory.length > 0 && calculationHistory[0].expr === expr) {
            return;
        }

        calculationHistory.unshift({ expr, result });
        
        // Cap history at 50 items
        if (calculationHistory.length > 50) {
            calculationHistory.pop();
        }

        localStorage.setItem('qs_history', JSON.stringify(calculationHistory));
        renderHistory();
    }

    function renderHistory() {
        if (calculationHistory.length === 0) {
            historyContainer.innerHTML = '<div class="history-empty">No calculations in this session.</div>';
            return;
        }

        historyContainer.innerHTML = '';
        calculationHistory.forEach((item, index) => {
            const div = document.createElement('div');
            div.className = 'history-item';
            div.innerHTML = `
                <div class="hist-expr">${item.expr}</div>
                <div class="hist-res">${item.result}</div>
            `;
            div.addEventListener('click', () => {
                playClick();
                calcDisplay.value = item.expr;
                exprPreview.innerText = '= ' + item.result;
                calcDisplay.focus();
                showStatus('HISTORY: ITEM LOADED');
            });
            historyContainer.appendChild(div);
        });
    }

    btnClearHistory.addEventListener('click', () => {
        playClick();
        calculationHistory = [];
        localStorage.removeItem('qs_history');
        renderHistory();
        showStatus('HISTORY TAPE CLEARED');
    });

    // -------------------------------------------------------------
    // UI Utility Helpers
    // -------------------------------------------------------------
    function updateClock() {
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        footerTime.innerText = `SYS_TIME: ${hours}:${minutes}:${seconds}`;
    }

    function showStatus(text) {
        footerLog.innerText = `SYSTEM STATUS: ${text}`;
        footerLog.style.color = '#fff';
        setTimeout(() => {
            footerLog.style.color = 'var(--text-muted)';
        }, 1500);
    }

    function showIndicator(show, text = 'READY') {
        if (show) {
            calcStatus.innerText = text;
            calcStatus.style.color = 'var(--accent-orange)';
        } else {
            calcStatus.innerText = 'READY';
            calcStatus.style.color = 'var(--text-muted)';
        }
    }
});
