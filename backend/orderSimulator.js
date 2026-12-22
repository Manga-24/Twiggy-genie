const db = require('./db');

async function advanceOrders() {
    await db.query(`
        UPDATE orders SET status = CASE
            WHEN created_at <= NOW() - INTERVAL '60 seconds'
                THEN 'DELIVERED'
            WHEN created_at <= NOW() - INTERVAL '40 seconds'
                THEN 'OUT_FOR_DELIVERY'
            WHEN created_at <= NOW() - INTERVAL '20 seconds'
                THEN 'PREPARING'
            WHEN created_at <= NOW() - INTERVAL '10 seconds'
                THEN 'ACCEPTED'
            ELSE 'PLACED'
        END
        WHERE status NOT IN ('DELIVERED', 'CANCELLED')
    `);
}

function startSimulator() {
    async function tick() {
        try {
            await advanceOrders();
        } catch (error) {
            console.error('Order simulator:', error.message);
        } finally {
            setTimeout(tick, 5000).unref();
        }
    }
    tick();
}

module.exports = { advanceOrders, startSimulator };