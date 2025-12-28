const API_URL = 'http://localhost:3000/api';

let currentUser = null;

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('to-register-btn').addEventListener('click', toggleAuthMode);
    document.getElementById('to-login-btn').addEventListener('click', toggleAuthMode);
    document.getElementById('logout-btn').addEventListener('click', logout);

    document.getElementById('convert-btn').addEventListener('click', performConversion);
    document.getElementById('save-history-btn').addEventListener('click', saveToHistory);
    document.getElementById('refresh-history-btn').addEventListener('click', loadHistory);
    document.getElementById('add-rep-btn').addEventListener('click', addReplacementRow);
    document.getElementById('copy-btn').addEventListener('click', copyToClipboard);
    document.getElementById('clear-btn').addEventListener('click', () => document.getElementById('input-text').value = '');
    document.getElementById('file-upload').addEventListener('change', handleFileUpload);
});

async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    
    try {
        const res = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        
        if (res.ok) {
            currentUser = await res.json();
            showApp();
        } else {
            const err = await res.json();
            showError(err.error);
        }
    } catch (err) { showError("Backend connection failed"); }
}

async function handleRegister(e) {
    e.preventDefault();
    const email = document.getElementById('reg-email').value;
    const password = document.getElementById('reg-password').value;

    try {
        const res = await fetch(`${API_URL}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });

        if (res.ok) {
            currentUser = await res.json();
            showApp();
        } else {
            const err = await res.json();
            showError(err.error);
        }
    } catch (err) { showError("Backend connection failed"); }
}

function showApp() {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');
    document.getElementById('user-display').textContent = currentUser.email;
    document.getElementById('auth-message').textContent = "";
    loadHistory();
}

function showError(msg) {
    const el = document.getElementById('auth-message');
    el.textContent = msg;
    el.className = "text-red-500 text-sm mt-2 text-center";
}

function logout() {
    currentUser = null;
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-screen').classList.add('hidden');
    document.getElementById('login-form').reset();
    document.getElementById('history-list').innerHTML = '';
}

function toggleAuthMode() {
    document.getElementById('login-form').classList.toggle('hidden');
    document.getElementById('register-form').classList.toggle('hidden');
    document.getElementById('auth-message').textContent = "";
}

async function performConversion() {
    const input = document.getElementById('input-text').value;
    const fromFormat = document.getElementById('from-format').value;
    const toFormat = document.getElementById('to-format').value;
    const caseOption = document.getElementById('case-option').value;
    const repKeys = document.querySelectorAll('.rep-key');
    const repVals = document.querySelectorAll('.rep-val');
    const replacements = [];
    repKeys.forEach((k, i) => {
        if(k.value && repVals[i].value) {
            replacements.push({ find: k.value, replace: repVals[i].value });
        }
    });

    if(!input) return alert("Please enter some text to convert.");

    try {
        const res = await fetch(`${API_URL}/convert`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                input,
                fromFormat,
                toFormat,
                caseOption,
                replacements
            })
        });

        const data = await res.json();

        if (res.ok) {
            document.getElementById('output-text').value = data.output;
        } else {
            document.getElementById('output-text').value = "Error: " + data.error;
        }
    } catch (err) {
        document.getElementById('output-text').value = "Error connecting to server.";
        console.error(err);
    }
}

async function saveToHistory() {
    if (!currentUser) return;
    const input = document.getElementById('input-text').value;
    const output = document.getElementById('output-text').value;
    
    if(!input || !output) return alert("Nothing to save");

    const payload = {
        userId: currentUser.id,
        input: input,
        output: output,
        fromFormat: document.getElementById('from-format').value,
        toFormat: document.getElementById('to-format').value,
        comment: document.getElementById('save-comment').value
    };

    try {
        const res = await fetch(`${API_URL}/history`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        if(res.ok) {
            document.getElementById('save-comment').value = '';
            loadHistory();
        } else {
            alert("Failed to save history");
        }
    } catch (err) { alert("Network Error"); }
}

async function loadHistory() {
    if (!currentUser) return;
    try {
        const res = await fetch(`${API_URL}/history/${currentUser.id}`);
        const history = await res.json();
        renderHistory(history);
    } catch (err) { console.error(err); }
}

function renderHistory(history) {
    const list = document.getElementById('history-list');
    if (history.length === 0) {
        list.innerHTML = '<p class="text-sm text-gray-400 text-center py-4">No history yet.</p>';
        return;
    }

    list.innerHTML = history.map(item => `
        <div class="bg-gray-50 p-3 rounded border border-gray-200 text-sm">
            <div class="flex justify-between items-start mb-2">
                <span class="font-bold text-gray-700">${item.from_format} &rarr; ${item.to_format}</span>
                <span class="text-xs text-gray-500">${new Date(item.created_at).toLocaleString()}</span>
            </div>
            ${item.comment ? `<p class="text-gray-600 italic mb-2">"${item.comment}"</p>` : ''}
            <button onclick="restoreHistory(this)" 
                data-input="${escapeHtml(item.input_text)}" 
                data-from="${item.from_format}" 
                data-to="${item.to_format}" 
                class="mt-1 text-blue-600 text-xs hover:underline">
                Load conversion
            </button>
        </div>
    `).join('');
}

window.restoreHistory = (btn) => {
    document.getElementById('input-text').value = btn.dataset.input;
    document.getElementById('output-text').value = btn.dataset.output;
    document.getElementById('from-format').value = btn.dataset.from;
    document.getElementById('to-format').value = btn.dataset.to;
};

function addReplacementRow() {
    const d = document.createElement('div');
    d.className = "flex gap-2 mb-2 items-center";
    d.innerHTML = `<input type="text" class="rep-key w-1/2 p-2 border rounded text-sm"><span class="text-gray-400">&rarr;</span><input type="text" class="rep-val w-1/2 p-2 border rounded text-sm"><button onclick="this.parentElement.remove()" class="text-red-500 font-bold px-2">&times;</button>`;
    document.getElementById('replacement-container').appendChild(d);
}

function copyToClipboard() {
    document.getElementById('output-text').select();
    document.execCommand('copy');
}

function handleFileUpload(e) {
    const f = e.target.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = (ev) => {
        document.getElementById('input-text').value = ev.target.result;
        const ext = f.name.split('.').pop().toLowerCase();
        if(['json','yaml','yml','xml','csv'].includes(ext)) document.getElementById('from-format').value = ext === 'yml' ? 'yaml' : ext;
    };
    r.readAsText(f);
}

function escapeHtml(t) { 
    return t ? t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;") : ""; 
}