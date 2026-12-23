const express = require('express');
const cors = require('cors');
require('dotenv').config();
const db = require('./db');
const { startSimulator } = require('./orderSimulator');
const authenticate = require('./authenticate');
const { findDishes } = require('./searchService');



const app = express();
app.use(cors({
    origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173'
}));
app.use(express.json());


const authRoutes = require('./auth');
app.use('/api/auth', authRoutes);
app.use('/api/eval', require('./evalRoute'));
app.use('/api/cart', require('./cartRoutes'));
app.use('/api/orders', require('./orderRoutes'));
app.use('/api/genie', require('./genieRoutes'));

app.get('/', (req, res) => {
    res.send('Twiggy Genie Backend is running');
});

app.get('/api/restaurants', async (req, res) => {
    const { city, cuisine } = req.query;

    try {
        const result = await db.query(`
            SELECT * FROM restaurants
            WHERE is_open = true
            AND ($1::text IS NULL OR LOWER(city) = LOWER($1))
            AND ($2::text IS NULL OR LOWER(cuisine) = LOWER($2))
            ORDER BY rating DESC
        `, [city || null, cuisine || null]);

        res.json(result.rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ message: 'Database query failed' });
    }
});

app.get('/api/restaurants/:id/menu', async (req, res) => {
    const { id } = req.params;

    try {
        const restaurant = await db.query(
            'SELECT id FROM restaurants WHERE id = $1', [id]
        );

        if (restaurant.rows.length === 0) {
            return res.status(404).json({
                message: 'Restaurant not found'
            });
        }

        const menu = await db.query(
            'SELECT * FROM dishes WHERE restaurant_id = $1', [id]
        );

        res.json(menu.rows);
    } catch (error) {
        console.error(error.message);
        res.status(500).json({ message: 'Database query failed' });
    }
});

const PORT = process.env.PORT || 5000;
app.post('/api/search', authenticate, async (req, res) => {
    try {
        const dishes = await findDishes(req.userId, req.body || {});
        res.json(dishes.slice(0, 20));
    } catch (error) {
        console.error(error.message);
        res.status(400).json({ message: 'Search failed' });
    }
});
const { mountMcp } = require('./mcpServer');
mountMcp(app);
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    startSimulator();
    console.log('Order simulator started');
});