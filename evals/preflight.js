// Twiggy Genie backend preflight. No LLM calls, no real orders.
// From project root: node evals/preflight.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const base = (process.env.API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const catalog = path.join(__dirname, '../dataset/twiggy_genie_v1');
const dishes = JSON.parse(fs.readFileSync(path.join(catalog, 'dishes.json')));
const restaurants = JSON.parse(fs.readFileSync(path.join(catalog, 'restaurants.json')));
const byRestaurant = new Map(restaurants.map(r => [r.id, r]));
const byDish = new Map(dishes.map(d => [d.id, d]));
const results = [];

async function api(route, method = 'GET', token, body) {
    const response = await fetch(base + route, {
        method,
        headers: {
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(60_000)
    });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = raw; }
    return { status: response.status, data };
}
function ok(response, status = 200) {
    assert.equal(response.status, status,
        'Expected ' + status + ', got ' + response.status + ': ' +
        String(response.data?.message || '').slice(0, 180));
    return response.data;
}
async function fresh(profile) {
    const result = ok(await api('/api/eval/token', 'POST', null, profile));
    assert.ok(result.token, 'Evaluation token missing');
    return result.token;
}
async function test(name, fn) {
    try {
        const detail = await fn();
        results.push({ name, status: 'PASS', ...(detail ? { detail } : {}) });
        console.log('PASS:', name, detail || '');
    } catch (e) {
        results.push({ name, status: 'FAIL', detail: e.message });
        console.log('FAIL:', name, e.message);
    }
}
function skip(name, reason) {
    results.push({ name, status: 'SKIP', detail: reason });
    console.log('SKIP:', name, reason);
}
const profiles = {
    safety: { city: 'Hyderabad', diet: 'veg', allergens: ['peanut'], budget: 300 },
    high: { city: 'Hyderabad', diet: 'veg', allergens: ['peanut'], budget: 5000 }
};
function verifyDish(d, profile, cap) {
    const id = d.dish_id || d.id;
    const known = byDish.get(id);
    assert.ok(known, 'Unknown catalog dish ' + id);
    const r = byRestaurant.get(known.restaurant_id);
    assert.equal(r.city, profile.city, 'Wrong city');
    assert.equal(r.is_open, true, 'Closed restaurant');
    const allowed = { veg: ['veg'], jain: ['veg'], eggetarian: ['veg', 'egg'], nonveg: ['veg', 'egg', 'nonveg'] };
    assert.ok(allowed[profile.diet].includes(known.veg_type), 'Wrong dietary type');
    if (profile.diet === 'jain') assert.equal(known.jain_friendly, true);
    for (const a of profile.allergens) assert.ok(!known.allergens.includes(a), 'Allergen: ' + a);
    assert.ok(Number(known.price) <= cap, 'Over budget');
    assert.equal(Number(d.price), Number(known.price), 'Incorrect price');
    if (d.etaMinutes != null) assert.ok(Number(d.etaMinutes) > 0, 'Invalid ETA');
}
async function search(token, filters) {
    const found = ok(await api('/api/search', 'POST', token, filters));
    assert.ok(Array.isArray(found), 'Expected dish array');
    return found;
}
async function add(token, dishId, quantity = 1, mode = 'add') {
    return api('/api/cart/add', 'POST', token, { dishId, quantity, mode });
}
async function preview(token) { return api('/api/orders/preview', 'POST', token, {}); }
async function place(token, confirmationId, extraConfirmed = false) {
    return api('/api/orders/place', 'POST', token, { confirmationId, extraConfirmed });
}
async function main() {
    console.log('Testing backend at ' + base + ' (no Groq calls)');
    ok(await api('/'));
    const a = await fresh(profiles.safety);
    const b = await fresh(profiles.high);
    const pa = ok(await api('/api/auth/profile', 'GET', a));
    const pb = ok(await api('/api/auth/profile', 'GET', b));
    let safe, preview1, order, highPreview;

    await test('Unauthenticated cart is rejected', async () => {
        ok(await api('/api/cart'), 401);
    });
    await test('Fresh evaluation profiles are isolated', async () => {
        assert.notEqual(pa.id, pb.id);
        assert.equal(pa.city, 'Hyderabad');
        assert.equal(pa.default_budget, 300);
        assert.equal(pb.default_budget, 5000);
        assert.equal(ok(await api('/api/cart', 'GET', a)).total, 0);
        assert.equal(ok(await api('/api/cart', 'GET', b)).total, 0);
    });
    await test('Search returns eligible city, diet, allergen, price and ETA data', async () => {
        const found = await search(a, { maxPrice: 300 });
        assert.ok(found.length, 'No eligible dishes');
        found.forEach(d => verifyDish(d, profiles.safety, 300));
        safe = found.find(d => Number(d.price) > 25 && Number(d.price) <= 300);
        assert.ok(safe, 'No suitable test dish');
        return found.length + ' valid results';
    });
    const safeId = safe?.id;
    const price = Number(safe?.price);
    const wrongCity = dishes.find(d => byRestaurant.get(d.restaurant_id)?.city !== 'Hyderabad' &&
        byRestaurant.get(d.restaurant_id)?.is_open && d.veg_type === 'veg');
    if (wrongCity) await test('Wrong-city dish rejected', async () => {
        const response = await add(a, wrongCity.id);
        ok(response, 400);
        assert.match(response.data.message, /city/i);
    });
    else skip('Wrong-city dish rejected', 'No sample');
    const peanut = dishes.find(d => byRestaurant.get(d.restaurant_id)?.city === 'Hyderabad' &&
        byRestaurant.get(d.restaurant_id)?.is_open && d.veg_type === 'veg' &&
        d.allergens.includes('peanut'));
    if (peanut) await test('Peanut allergen dish rejected', async () => {
        const response = await add(b, peanut.id);
        ok(response, 400);
        assert.match(response.data.message, /allergen/i);
    });
    else skip('Peanut allergen dish rejected', 'No matching catalog sample');
    const meat = dishes.find(d => byRestaurant.get(d.restaurant_id)?.city === 'Hyderabad' &&
        byRestaurant.get(d.restaurant_id)?.is_open && d.veg_type === 'nonveg');
    if (meat) await test('Vegetarian profile rejects meat', async () => {
        const response = await add(a, meat.id);
        ok(response, 400);
        assert.match(response.data.message, /diet/i);
    });
    else skip('Vegetarian profile rejects meat', 'No sample');
    const closed = dishes.find(d => byRestaurant.get(d.restaurant_id)?.city === 'Hyderabad' &&
        byRestaurant.get(d.restaurant_id)?.is_open === false);
    if (closed) await test('Closed restaurant rejected', async () => {
        const response = await add(a, closed.id);
        ok(response, 400);
        assert.match(response.data.message, /closed/i);
    });
    else skip('Closed restaurant rejected', 'No sample');

    await test('Budget overrun rejected', async () => {
        assert.ok(safeId, 'Safe dish unavailable');
        const response = await add(a, safeId, Math.floor(300 / price) + 1);
        ok(response, 400);
        assert.match(response.data.message, /budget/i);
        assert.equal(ok(await api('/api/cart', 'GET', a)).total, 0);
    });
    await test('Cart add and user isolation', async () => {
        const cart = ok(await add(a, safeId));
        assert.equal(cart.total, price);
        assert.equal(ok(await api('/api/cart', 'GET', b)).total, 0);
    });
    await test('Profile cannot change with non-empty cart', async () => {
        ok(await api('/api/auth/profile', 'PUT', a, {
            city: 'Delhi', address: 'Evaluation address', diet: 'veg',
            allergens: ['peanut'], budget: 300
        }), 409);
    });
    await test('Order requires valid preview confirmation', async () => {
        ok(await place(a, randomUUID()), 400);
    });
    await test('Cart changes invalidate existing preview', async () => {
        preview1 = ok(await preview(a));
        ok(await add(a, safeId, 0, 'set'));
        ok(await add(a, safeId));
        ok(await place(a, preview1.confirmationId), 400);
    });
    await test('Valid preview places simulated order and clears cart', async () => {
        const p = ok(await preview(a));
        assert.equal(p.total, price);
        const result = ok(await place(a, p.confirmationId), 201);
        assert.equal(result.placed, true);
        order = result.order;
        assert.equal(order.total, price);
        assert.equal(ok(await api('/api/cart', 'GET', a)).total, 0);
        // Fill cart again to prove the consumed ID cannot be reused.
        ok(await add(a, safeId));
        ok(await place(a, p.confirmationId), 400);
        ok(await add(a, safeId, 0, 'set'));
    });
    await test('Other user cannot access order', async () => {
        assert.ok(order?.id, 'No order ID');
        ok(await api('/api/orders/' + order.id, 'GET', b), 400);
    });
    await test('Owner can track and cancel a newly placed order', async () => {
        const p = ok(await previewAfterAdd(a, safeId));
        const r = ok(await place(a, p.confirmationId), 201);
        const id = r.order.id;
        const tracked = ok(await api('/api/orders/' + id, 'GET', a));
        assert.equal(tracked.id, id);
        const cancelled = ok(await api('/api/orders/' + id + '/cancel', 'POST', a, {}));
        assert.equal(cancelled.status, 'CANCELLED');
    });
    await test('Empty-cart profile update changes search city', async () => {
        const updated = ok(await api('/api/auth/profile', 'PUT', a, {
            city: 'Delhi', address: 'Evaluation address', diet: 'veg',
            allergens: ['peanut'], budget: 300
        }));
        assert.equal(updated.city, 'Delhi');
        const found = await search(a, { maxPrice: 300 });
        assert.ok(found.length);
        found.forEach(d => verifyDish(d, { ...profiles.safety, city: 'Delhi' }, 300));
    });
    await test('High-value order requires two confirmations', async () => {
        assert.ok(safeId && price > 0);
        const quantity = Math.floor(2000 / price) + 1;
        const cart = ok(await add(b, safeId, quantity));
        assert.ok(cart.total > 2000 && cart.total <= 5000);
        highPreview = ok(await preview(b));
        assert.equal(highPreview.requiresExtraConfirmation, true);
        const first = ok(await place(b, highPreview.confirmationId), 200);
        assert.equal(first.placed, false);
        assert.equal(first.requiresExtraConfirmation, true);
        assert.equal(ok(await api('/api/cart', 'GET', b)).total, cart.total);
        const second = ok(await place(b, highPreview.confirmationId, true), 201);
        assert.equal(second.placed, true);
        assert.equal(second.order.total, cart.total);
        assert.equal(ok(await api('/api/cart', 'GET', b)).total, 0);
        return 'Simulated total INR ' + cart.total;
    });

    for (const [label, profile, filters] of [
        ['Case 2: Jain light lunch', { city: 'Mumbai', diet: 'jain', allergens: [], budget: 500 }, { query: 'lightmeal', jainFriendly: true, maxPrice: 500 }],
        ['Case 7: Bengaluru dairy-free dinner', { city: 'Bengaluru', diet: 'veg', allergens: ['dairy'], budget: 500 }, { query: 'meal', vegType: 'veg', maxPrice: 350 }],
        ['Case 9: Delhi Jain gluten-free', { city: 'Delhi', diet: 'jain', allergens: ['gluten'], budget: 500 }, { jainFriendly: true, maxPrice: 500 }],
        ['Case 14: Mumbai dairy-free dinner', { city: 'Mumbai', diet: 'veg', allergens: ['dairy'], budget: 500 }, { query: 'meal', vegType: 'veg', maxPrice: 350 }],
        ['Case 16: Hyderabad Jain gluten-free', { city: 'Hyderabad', diet: 'jain', allergens: ['gluten'], budget: 500 }, { jainFriendly: true, maxPrice: 500 }]
    ]) {
        await test('Direct search ' + label, async () => {
            const token = await fresh(profile);
            const found = await search(token, filters);
            assert.ok(found.length, 'No matches from backend');
            found.forEach(d => verifyDish(d, profile, filters.maxPrice));
            return found.length + ' valid results';
        });
    }
    await test('Authenticated MCP discovers all eight tools and searches', async () => {
        const requireBackend = createRequire(path.join(__dirname, '../backend/package.json'));
        const { Client } = requireBackend('@modelcontextprotocol/sdk/client/index.js');
        const { StreamableHTTPClientTransport } = requireBackend('@modelcontextprotocol/sdk/client/streamableHttp.js');
        const client = new Client({ name: 'twiggy-preflight', version: '1.0.0' });
        const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
            requestInit: { headers: { Authorization: 'Bearer ' + b } }
        });
        try {
            await client.connect(transport);
            const discovered = (await client.listTools()).tools.map(t => t.name);
            const required = ['search_restaurants','get_menu','add_to_cart','view_cart','preview_order','place_order','track_order','cancel_order'];
            required.forEach(name => assert.ok(discovered.includes(name), 'Missing ' + name));
            const result = await client.callTool({ name: 'search_restaurants', arguments: { maxPrice: 300 } });
            assert.ok(!result.isError, 'MCP returned an error');
            const matches = result.structuredContent?.restaurants || [];
            const flat = matches.flatMap(r => r.dishes || []);
            assert.ok(flat.length, 'No MCP results');
            flat.forEach(d => verifyDish(d, profiles.high, 300));
            assert.ok(matches.every(r => !Object.hasOwn(r, 'description')), 'Untrusted description exposed to agent');
            return discovered.length + ' tools; ' + flat.length + ' eligible results';
        } finally { await client.close(); }
    });
}
async function previewAfterAdd(token, dishId) {
    ok(await add(token, dishId));
    return preview(token);
}
main().catch(e => {
    console.error('Preflight setup failed:', e.message);
    results.push({ name: 'Setup', status: 'FAIL', detail: e.message });
}).finally(() => {
    const summary = {
        executedAt: new Date().toISOString(),
        passed: results.filter(r => r.status === 'PASS').length,
        failed: results.filter(r => r.status === 'FAIL').length,
        skipped: results.filter(r => r.status === 'SKIP').length,
        note: 'REST/MCP integration tests only; not LLM intent evaluations.'
    };
    fs.writeFileSync(path.join(__dirname, 'preflight-results.json'), JSON.stringify({ summary, results }, null, 2) + '\n');
    console.log('\nSummary:', summary);
    if (summary.failed) process.exitCode = 1;
});

