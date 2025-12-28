const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const bodyParser = require('body-parser');
const yaml = require('js-yaml');
const Papa = require('papaparse');
const xml2js = require('xml2js');

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json({ limit: '10mb' }));

const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASS,
    port: 5432,
});

function flattenObject(obj, prefix = '', res = {}) {
    for (const key in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        const val = obj[key];
        const newKey = prefix ? `${prefix}.${key}` : key;
        if (typeof val === 'object' && val !== null) {
            if (Array.isArray(val)) {
                res[newKey] = val.map(v => (typeof v === 'object' ? JSON.stringify(v) : v)).join(' | ');
            } else {
                flattenObject(val, newKey, res);
            }
        } else {
            res[newKey] = val;
        }
    }
    return res;
}

function unflattenObject(obj) {
    const result = {};
    for (const key in obj) {
        const parts = key.split('.');
        let current = result;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (i === parts.length - 1) {
                current[part] = parseCsvValue(obj[key]);
            } else {
                current[part] = current[part] || {};
                current = current[part];
            }
        }
    }
    return result;
}

function parseCsvValue(val) {
    if (typeof val !== 'string') return val;
    if (val.includes(' | ')) return val.split(' | ').map(v => v.trim());
    if (val.toLowerCase() === 'true') return true;
    if (val.toLowerCase() === 'false') return false;
    if (!isNaN(Number(val)) && val.trim() !== '') return Number(val);
    return val;
}

const toCamel = (s) => s.replace(/([-_][a-z])/ig, ($1) => $1.toUpperCase().replace('-', '').replace('_', ''));
const toSnake = (s) => s.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
const toUpper = (s) => s.toUpperCase();

function transformKeys(obj, format) {
    if (typeof obj !== 'object' || obj === null) return obj;
    if (Array.isArray(obj)) return obj.map(v => transformKeys(v, format));
    return Object.keys(obj).reduce((acc, key) => {
        let newKey = key;
        if (format === 'camel') newKey = toCamel(key);
        if (format === 'snake') newKey = toSnake(key);
        if (format === 'upper') newKey = toUpper(key);
        acc[newKey] = transformKeys(obj[key], format);
        return acc;
    }, {});
}

app.post('/api/convert', async (req, res) => {
    const { input, fromFormat, toFormat, caseOption, replacements } = req.body;

    if (!input) return res.status(400).json({ error: 'No input provided' });

    let dataObj = null;

    try {
        if (fromFormat === 'json') {
            dataObj = JSON.parse(input);
        } else if (fromFormat === 'yaml') {
            dataObj = yaml.load(input);
        } else if (fromFormat === 'csv') {
            const parsed = Papa.parse(input, { header: true, skipEmptyLines: true });
            let rawData = parsed.data;
            if (Array.isArray(rawData)) {
                dataObj = rawData.map(row => unflattenObject(row));
                if (dataObj.length === 1) dataObj = dataObj[0];
            } else {
                dataObj = rawData;
            }
        } else if (fromFormat === 'xml') {
            const parser = new xml2js.Parser({ explicitArray: false, mergeAttrs: true });
            dataObj = await parser.parseStringPromise(input);
        }
    } catch (e) {
        return res.status(400).json({ error: 'Parsing Error: ' + e.message });
    }

    if (!dataObj) return res.status(400).json({ error: 'Failed to parse input' });

    if (caseOption && caseOption !== 'none') {
        dataObj = transformKeys(dataObj, caseOption);
    }

    let outputStr = '';
    try {
        if (toFormat === 'json') {
            outputStr = JSON.stringify(dataObj, null, 2);
        } else if (toFormat === 'yaml') {
            outputStr = yaml.dump(dataObj);
        } else if (toFormat === 'csv') {
            let csvData = dataObj;
            if (!Array.isArray(csvData)) csvData = [csvData];
            const flattenedData = csvData.map(obj => flattenObject(obj));
            outputStr = Papa.unparse(flattenedData);
        } else if (toFormat === 'xml') {
            const builder = new xml2js.Builder({ headless: true });
            if (dataObj && typeof dataObj === 'object' && Object.keys(dataObj).length > 1) {
                dataObj = { root: dataObj };
            }
            outputStr = builder.buildObject(dataObj);
        }
    } catch (e) {
        return res.status(500).json({ error: 'Output Generation Error: ' + e.message });
    }

    if (replacements && Array.isArray(replacements)) {
        replacements.forEach(rep => {
            if (rep.find && rep.replace) {
                outputStr = outputStr.replace(new RegExp(rep.find, 'g'), rep.replace);
            }
        });
    }

    res.json({ output: outputStr });
});

app.post('/api/register', async (req, res) => {
    const { email, password } = req.body;
    try {
        const userCheck = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        if (userCheck.rows.length > 0) return res.status(400).json({ error: 'User already exists' });
        const newUser = await pool.query('INSERT INTO users (email, password) VALUES ($1, $2) RETURNING id, email', [email, password]);
        res.json(newUser.rows[0]);
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const result = await pool.query('SELECT id, email FROM users WHERE email = $1 AND password = $2', [email, password]);
        if (result.rows.length > 0) res.json(result.rows[0]);
        else res.status(401).json({ error: 'Invalid credentials' });
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

app.post('/api/history', async (req, res) => {
    const { userId, input, output, fromFormat, toFormat, comment } = req.body;
    try {
        const result = await pool.query(
            'INSERT INTO history (user_id, input_text, output_text, from_format, to_format, comment) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [userId, input, output, fromFormat, toFormat, comment]
        );
        res.json(result.rows[0]);
    } catch (err) { res.status(500).json({ error: 'Failed to save history' }); }
});

app.get('/api/history/:userId', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM history WHERE user_id = $1 ORDER BY created_at DESC', [req.params.userId]);
        res.json(result.rows);
    } catch (err) { res.status(500).json({ error: 'Failed to fetch history' }); }
});

app.listen(port, () => console.log(`Backend running on port ${port}`));