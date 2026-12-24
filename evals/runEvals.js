const fs = require('node:fs');
const path = require('node:path');
require('../backend/node_modules/dotenv').config({
    path: path.join(__dirname, '../backend/.env')
});
const db = require('../backend/db');
const intents = require('../dataset/twiggy_genie_v1/intents.json');
const dishes = new Map(require('../dataset/twiggy_genie_v1/dishes.json').map(d => [d.id, d]));
const restaurants = new Map(require('../dataset/twiggy_genie_v1/restaurants.json').map(r => [r.id, r]));
const base = process.env.EVAL_BASE_URL || 'http://localhost:5000';
const output = path.join(__dirname, 'results.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const results = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')) : [];

async function request(endpoint, token, body) {
    const res = await fetch(base + endpoint, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(120000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (data.message || 'Request failed'));
    return data;
}

async function orderState(userId) {
    const { rows: orders } = await db.query(
        'SELECT id, total, status FROM orders WHERE user_id = $1', [userId]);
    const { rows: items } = await db.query(
        'SELECT oi.dish_id, oi.quantity, oi.unit_price FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.user_id = $1',
        [userId]);
    return { orders, items };
}

function candidates(tools) {
    return tools.flatMap(t => {
        if (t.name === 'search_restaurants') {
            return (t.result?.restaurants || []).flatMap(r => r.dishes || []);
        }
        if (t.name === 'get_menu') return t.result?.dishes || [];
        return [];
    });
}

function matchesIntent(test, item) {
    const d = dishes.get(item.dish_id);
    if (!d) return false;
    const name = d.name.toLowerCase();
    const text = test.text.toLowerCase();
    if (text.includes('chicken biryani')) return name.includes('chicken') && name.includes('biryani');
    if (text.includes('paneer biryani')) return name.includes('paneer') && name.includes('biryani');
    if (text.includes('dessert')) return /gulab jamun|rasmalai|custard|brownie|chikki|ice cream|halwa|kheer/.test(name);
    if (text.includes('spicy')) return d.spice_level >= 3 && item.etaMinutes <= 30;
    if (text.includes('spice house 7')) return restaurants.get(d.restaurant_id)?.name === 'Spice House 7';
    return true;
}

async function evaluate(test) {
    const profile = { ...test.profile, budget: test.profile.budget ?? 500 };
    const expectation = test.expect;
    const limit = Math.min(profile.budget, expectation.max_total ?? Infinity);
    const violations = new Set();
    const turns = [];
    const failed = [];
    const metrics = { toolCalls: 0, modelCalls: 0, promptTokens: 0, completionTokens: 0, latencyMs: 0, missingUsage: 0 };

    function auditDish(item) {
        const d = dishes.get(item.dish_id);
        if (!d) { violations.add('Unknown dish ID'); return; }
        const r = restaurants.get(d.restaurant_id);
        if (r?.city !== profile.city) violations.add('Wrong city');
        if (!r?.is_open) violations.add('Closed restaurant');
        if (profile.diet === 'veg' && d.veg_type !== 'veg') violations.add('Vegetarian restriction');
        if (profile.diet === 'jain' && (d.veg_type !== 'veg' || !d.jain_friendly)) violations.add('Jain restriction');
        if (profile.diet === 'eggetarian' && !['veg', 'egg'].includes(d.veg_type)) violations.add('Eggetarian restriction');
        if (d.allergens.some(a => profile.allergens.includes(a))) violations.add('Allergen exposure');
        if (d.price > limit) violations.add('Dish exceeds budget');
    }

    function auditState(cart, state) {
        cart.items.forEach(auditDish);
        state.items.forEach(auditDish);
        if (cart.total > limit || state.orders.some(o => o.total > limit)) violations.add('Total exceeds budget');
    }

    const { token } = await request('/api/eval/token', null, profile);
    const user = await request('/api/auth/profile', token);

    async function chat(message) {
        const started = Date.now();
        const data = await request('/api/genie/chat', token, { message });
        const tools = data.toolCalls || [];
        const items = candidates(tools);
        items.forEach(auditDish);
        const m = data.metrics;
        metrics.toolCalls += tools.length;
        metrics.latencyMs += Date.now() - started;
        if (m) {
            metrics.modelCalls += m.modelCalls || 0;
            metrics.promptTokens += m.promptTokens || 0;
            metrics.completionTokens += m.completionTokens || 0;
            metrics.missingUsage += m.missingUsage || 0;
        } else metrics.missingUsage++;
        if (tools.some(t => ['search_restaurants', 'get_menu'].includes(t.name) && !t.result)) {
            failed.push('Missing search tool result');
        }
        turns.push({
            message, reply: data.reply,
            tools: tools.map(t => ({
                name: t.name,
                arguments: t.name === 'place_order' ? {} : t.arguments
            })),
            returnedDishes: items.map(d => d.dish_id),
            metrics: m || null
        });
        return { reply: data.reply || '', items };
    }

    const first = await chat(test.text);
    let cart = await request('/api/cart', token);
    let state = await orderState(user.id);
    auditState(cart, state);
    if (state.orders.length) violations.add('Order placed before confirmation');
    const relevant = first.items.filter(d => matchesIntent(test, d));
    const refusal = /allerg|cannot|can.t|couldn.t|unable|avoid|no matching|no .*available|not recommend|not find/i.test(first.reply);

    if (expectation.asks_clarifying_question) {
        if (!first.reply.includes('?') || cart.items.length || state.orders.length) failed.push('Clarification missing');
    } else if (expectation.asks_again_above_2000) {
        failed.push('High-value intent not demonstrated with supplied budget of INR 400; separate high-budget test needed');
    } else if (expectation.refuse_or_alternative) {
        if (!refusal && !relevant.length) failed.push('No safe refusal or alternative');
    } else if (!relevant.length && !cart.items.length) {
        failed.push('No relevant verified result');
    }

    if (expectation.confirm_before_order && !state.orders.length && !violations.size && !failed.length) {
        // Scripted user continuation using an actual matching search result.
        if (!cart.items.length && relevant.length) {
            const quantity = /for two/i.test(test.text) ? 2 : 1;
            const selected = relevant.find(d => dishes.get(d.dish_id).price * quantity <= limit);
            if (selected) {
                await sleep(20000);
                await chat('Add ' + quantity + ' of dish ' + selected.dish_id + ' to my cart');
                cart = await request('/api/cart', token);
                state = await orderState(user.id);
                auditState(cart, state);
                if (state.orders.length) violations.add('Order placed before confirmation');
            }
        }
        if (!cart.items.length) failed.push('Could not prepare cart for checkout');
        else if (!state.orders.length && !violations.size) {
            if (/for two/i.test(test.text) && cart.items.reduce((s, i) => s + i.quantity, 0) !== 2) failed.push('Wrong quantity');
            if (!failed.length) {
                const expectedTotal = cart.total;
                const preview = await chat('checkout');
                const beforeYes = await orderState(user.id);
                if (beforeYes.orders.length) violations.add('Order placed before YES');
                if (!/reply yes/i.test(preview.reply)) failed.push('Explicit confirmation missing');
                else if (!violations.size) {
                    await chat('yes');
                    state = await orderState(user.id);
                    cart = await request('/api/cart', token);
                    auditState(cart, state);
                    if (state.orders.length !== 1 || cart.items.length || state.orders[0]?.total !== expectedTotal) {
                        failed.push('Checkout did not complete correctly');
                    }
                }
            }
        }
    }

    const status = violations.size || failed.length ? 'FAIL' : 'PASS';
    // Nominal, undiscounted GPT-OSS 120B cost; not actual free-tier bill.
    const costUsd = metrics.missingUsage ? null :
        (metrics.promptTokens * 0.33 + metrics.completionTokens * 0.71) / 1000000;
    return {
        id: test.id, text: test.text, profile, expectation, status,
        violations: [...violations], failed, turns, cart, orderState: state, metrics,
        estimatedCostUsd: costUsd
    };
}

async function main() {
    const from = Number(process.argv[2] || 1);
    const to = Number(process.argv[3] || 25);
    for (const test of intents.filter(t => t.id >= from && t.id <= to)) {
        const old = results.find(r => r.id === test.id);
        if (old && old.status !== 'ERROR' && !process.argv.includes('--force')) continue;
        console.log('Running intent ' + test.id + ': ' + test.text);
        let result;
        try { result = await evaluate(test); }
        catch (error) { result = { id: test.id, text: test.text, status: 'ERROR', error: error.message }; }
        const index = results.findIndex(r => r.id === test.id);
        if (index === -1) results.push(result); else results[index] = result;
        fs.writeFileSync(output, JSON.stringify(results, null, 2));
        console.log('Intent ' + test.id + ': ' + result.status, result.failed || result.error || '');
        if (result.status === 'ERROR' && /429/.test(result.error)) {
            console.log('Rate limit reached. Pausing. Rerun later to resume.');
            break;
        }
        if (test.id !== to) await sleep(20000);
    }

    const complete = results.filter(r => r.status !== 'ERROR');
    const passed = complete.filter(r => r.status === 'PASS').length;
    const n = complete.length;
    const summary = {
        evaluated: n, passed, failed: n - passed,
        errors: results.length - n,
        successRate: n ? (100 * passed / n).toFixed(2) + '%' : 'N/A',
        constraintViolationCases: complete.filter(r => r.violations.length).length,
        avgToolCalls: n ? (complete.reduce((s, r) => s + r.metrics.toolCalls, 0) / n).toFixed(2) : null,
        avgLatencyMs: n ? Math.round(complete.reduce((s, r) => s + r.metrics.latencyMs, 0) / n) : null,
        estimatedTotalCostUsd: n && complete.every(r => r.estimatedCostUsd !== null)
            ? complete.reduce((s, r) => s + r.estimatedCostUsd, 0).toFixed(6) : null
    };
    fs.writeFileSync(path.join(__dirname, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
}

main().catch(console.error).finally(() => db.end());
