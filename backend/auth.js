const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const authenticate = require('./authenticate');

const router = express.Router();

const diets = ['veg', 'nonveg', 'jain', 'eggetarian'];

router.post('/signup', async (req, res) => {
    const { email, password, address, city, diet,
        allergens = [], budget = 500 } = req.body || {};

    if (typeof email !== 'string' || !email.includes('@') ||
        typeof password !== 'string' || password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72 ||
        typeof address !== 'string' || !address.trim() ||
        typeof city !== 'string' || !city.trim() ||
        !diets.includes(diet) ||
        !Array.isArray(allergens) ||
        !allergens.every(a => typeof a === 'string') ||
        !Number.isInteger(budget) || budget <= 0) {
        return res.status(400).json({ message: 'Invalid user details' });
    }

    try {
        const hash = await bcrypt.hash(password, 12);

        const result = await db.query(`
            INSERT INTO users
            (email, password_hash, address, city, diet,
             allergens, default_budget)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id, email, city, diet, allergens, default_budget
        `, [email.trim().toLowerCase(), hash, address,
            city.trim(), diet,
            allergens.map(a => a.trim().toLowerCase()), budget]);

        const user = result.rows[0];
        const token = jwt.sign({ sub: user.id },
            process.env.JWT_SECRET, { expiresIn: '1d' });

        res.status(201).json({ user, token });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({ message: 'Email already exists' });
        }
        console.error(error.message);
        res.status(500).json({ message: 'Signup failed' });
    }
});
router.post('/login', async (req, res) => {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' ||
        typeof password !== 'string' ||
        Buffer.byteLength(password, 'utf8') > 72) {
        return res.status(400).json({ message: 'Invalid login details' });
    }

    try {
        const result = await db.query(
            'SELECT id, email, password_hash FROM users WHERE email = $1',
            [email.trim().toLowerCase()]
        );

        const user = result.rows[0];

        if (!user || !await bcrypt.compare(password, user.password_hash)) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const token = jwt.sign({ sub: user.id },
            process.env.JWT_SECRET, { expiresIn: '1d' });

        res.json({ message: 'Login successful', token });
    } catch (error) {
        res.status(500).json({ message: 'Login failed' });
    }
});
router.get('/profile', authenticate, async (req, res) => {
    try {
        const result = await db.query(`
            SELECT id, email, address, city, diet,
                   allergens, default_budget
            FROM users WHERE id = $1
        `, [req.userId]);

        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'User not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        res.status(500).json({ message: 'Profile failed' });
    }
});

module.exports = router;