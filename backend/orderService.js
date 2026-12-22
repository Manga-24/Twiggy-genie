const db = require('./db');
const { checkDish } = require('./guardrails');

function orderError(message) {
    return Object.assign(new Error(message), { status: 400 });
}

async function validateCart(client, userId) {
    const userResult = await client.query(
        'SELECT * FROM users WHERE id = $1', [userId]
    );
    const user = userResult.rows[0];
    if (!user) throw orderError('User not found');

    const locked = await client.query(
        'SELECT version FROM carts WHERE user_id = $1 FOR UPDATE',
        [userId]
    );
    if (!locked.rows.length) throw orderError('Cart is empty');

    const result = await client.query(`
        SELECT d.*, c.quantity, r.city, r.is_open
        FROM cart_items c
        JOIN dishes d ON d.id = c.dish_id
        JOIN restaurants r ON r.id = d.restaurant_id
        WHERE c.user_id = $1
    `, [userId]);

    if (!result.rows.length) throw orderError('Cart is empty');

    let total = 0;
    for (const dish of result.rows) {
        const reason = checkDish(user, dish);
        if (reason) throw orderError(reason);
        total += dish.price * dish.quantity;
    }

    if (total > user.default_budget) {
        throw orderError('Cart exceeds your budget');
    }

    return {
        version: locked.rows[0].version,
        items: result.rows.map(d => ({
            dish_id: d.id, name: d.name,
            price: d.price, quantity: d.quantity
        })),
        total
    };
}

async function previewOrder(userId) {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const cart = await validateCart(client, userId);
        const result = await client.query(`
            INSERT INTO confirmations
            (user_id, cart_version, total, expires_at)
            VALUES ($1, $2, $3, NOW() + INTERVAL '5 minutes')
            RETURNING id, expires_at
        `, [userId, cart.version, cart.total]);

        await client.query('COMMIT');
        return {
            ...cart,
            confirmationId: result.rows[0].id,
            expiresAt: result.rows[0].expires_at,
            requiresExtraConfirmation: cart.total > 2000
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}
async function placeOrder(userId, confirmationId, extraConfirmed = false) {
    if (typeof confirmationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(confirmationId)) {
        throw orderError('Valid confirmation ID required');
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const cart = await validateCart(client, userId);

        const result = await client.query(`
            SELECT * FROM confirmations
            WHERE id = $1 AND user_id = $2
            AND used_at IS NULL AND expires_at > clock_timestamp()
            FOR UPDATE
        `, [confirmationId, userId]);

        const confirmation = result.rows[0];
        if (!confirmation || confirmation.cart_version !== cart.version ||
            confirmation.total !== cart.total) {
            throw orderError('Invalid, expired or changed cart confirmation');
        }

        if (cart.total > 2000) {
            if (!confirmation.first_confirmed_at) {
                await client.query(`
                    UPDATE confirmations SET first_confirmed_at = NOW()
                    WHERE id = $1
                `, [confirmationId]);
                await client.query('COMMIT');
                return { placed: false, requiresExtraConfirmation: true,
                    confirmationId, total: cart.total };
            }
            if (extraConfirmed !== true) {
                throw orderError('Additional confirmation required');
            }
        }

        const orderResult = await client.query(`
            INSERT INTO orders (user_id, total)
            VALUES ($1, $2) RETURNING *
        `, [userId, cart.total]);
        const order = orderResult.rows[0];

        for (const item of cart.items) {
            await client.query(`
                INSERT INTO order_items (order_id, dish_id, quantity, unit_price)
                VALUES ($1, $2, $3, $4)
            `, [order.id, item.dish_id, item.quantity, item.price]);
        }

        await client.query(`UPDATE confirmations SET used_at = NOW()
            WHERE id = $1`, [confirmationId]);
        await client.query('DELETE FROM cart_items WHERE user_id = $1', [userId]);
        await client.query('UPDATE carts SET version = version + 1 WHERE user_id = $1', [userId]);

        await client.query('COMMIT');
        return { placed: true, order };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}
async function trackOrder(userId, orderId) {
    const result = await db.query(`
        SELECT id, total, status, created_at
        FROM orders WHERE id::text = $1 AND user_id = $2
    `, [orderId, userId]);

    if (!result.rows.length) throw orderError('Order not found');
    return result.rows[0];
}

async function cancelOrder(userId, orderId) {
    const result = await db.query(`
        UPDATE orders SET status = 'CANCELLED'
        WHERE id::text = $1 AND user_id = $2
        AND status IN ('PLACED', 'ACCEPTED', 'PREPARING')
        AND created_at > NOW() - INTERVAL '40 seconds'
        RETURNING id, status, total
    `, [orderId, userId]);

    if (!result.rows.length) {
        throw orderError('Order not found or too late to cancel');
    }
    return result.rows[0];
}

module.exports = { previewOrder, placeOrder, trackOrder, cancelOrder };