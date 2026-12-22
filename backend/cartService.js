const db = require('./db');
const { checkDish } = require('./guardrails');

function cartError(message) {
    return Object.assign(new Error(message), { status: 400 });
}

async function viewCart(userId, client = db) {
    const result = await client.query(`
        SELECT c.dish_id, d.name, d.restaurant_id,
               d.price, c.quantity
        FROM cart_items c
        JOIN dishes d ON d.id = c.dish_id
        WHERE c.user_id = $1
    `, [userId]);

    const items = result.rows;
    const total = items.reduce((sum, item) =>
        sum + item.price * item.quantity, 0);

    return { items, total };
}
async function addToCart(userId, dishId, quantity = 1, mode = 'add', maxTotal) {
    if (typeof dishId !== 'string' ||
        !['add', 'set'].includes(mode) ||
        !Number.isInteger(quantity) || quantity < 0 || quantity > 99 ||
        (mode === 'add' && quantity === 0) ||
        (maxTotal != null && (!Number.isInteger(maxTotal) || maxTotal <= 0))) {
        throw cartError('Invalid dish, quantity or mode');
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const user = (await client.query(
            'SELECT * FROM users WHERE id = $1', [userId]
        )).rows[0];
        if (!user) throw cartError('User not found');

        await client.query(`INSERT INTO carts (user_id)
            VALUES ($1) ON CONFLICT DO NOTHING`, [userId]);
        await client.query(`SELECT version FROM carts
            WHERE user_id = $1 FOR UPDATE`, [userId]);

        const dish = (await client.query(`
            SELECT d.*, r.city, r.is_open FROM dishes d
            JOIN restaurants r ON d.restaurant_id = r.id
            WHERE d.id = $1`, [dishId])).rows[0];
        if (!dish) throw cartError('Dish not found');

        const cart = await viewCart(userId, client);
        const oldQty = cart.items.find(i => i.dish_id === dishId)?.quantity || 0;
        const newQty = mode === 'set' ? quantity : oldQty + quantity;
        if (newQty > 99) throw cartError('Quantity limit exceeded');

        if (newQty === 0) {
            await client.query(`DELETE FROM cart_items
                WHERE user_id = $1 AND dish_id = $2`, [userId, dishId]);
        } else {
            const reason = checkDish(user, dish);
            if (reason) throw cartError(reason);
            const newTotal = cart.total + dish.price * (newQty - oldQty);
            const budget = Math.min(user.default_budget, maxTotal ?? user.default_budget);
            if (newTotal > budget) throw cartError('Cart exceeds your budget');

            await client.query(`INSERT INTO cart_items
                (user_id, dish_id, quantity) VALUES ($1,$2,$3)
                ON CONFLICT (user_id, dish_id) DO UPDATE
                SET quantity = EXCLUDED.quantity`, [userId, dishId, newQty]);
        }

        await client.query(`UPDATE carts SET version = version + 1
            WHERE user_id = $1`, [userId]);
        const updated = await viewCart(userId, client);
        await client.query('COMMIT');
        return updated;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}
module.exports = { addToCart, viewCart };