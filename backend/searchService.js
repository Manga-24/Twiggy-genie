const db = require('./db');
const { checkDish } = require('./guardrails');
const { calculateEta } = require('./eta');

async function findDishes(userId, filters = {}) {
    const userResult = await db.query(
        'SELECT * FROM users WHERE id = $1', [userId]
    );
    const user = userResult.rows[0];
    if (!user) throw new Error('User not found');

    const center = await db.query(`
        SELECT AVG(lat) AS lat, AVG(lng) AS lng
        FROM restaurants WHERE LOWER(city) = LOWER($1)
    `, [user.city]);

    const location = {
        lat: user.lat ?? center.rows[0].lat,
        lng: user.lng ?? center.rows[0].lng
    };
    const estimated = user.lat == null || user.lng == null;

    const result = await db.query(`
        SELECT d.*, r.name AS restaurant_name,
               r.city, r.cuisine, r.lat, r.lng,
               r.rating::float AS restaurant_rating, r.is_open
        FROM dishes d JOIN restaurants r
        ON r.id = d.restaurant_id
        WHERE LOWER(r.city) = LOWER($1) AND r.is_open = true
    `, [user.city]);

    const maxPrice = Math.min(
        user.default_budget,
        filters.maxPrice ?? user.default_budget
    );

    if (location.lat == null || location.lng == null) return [];

    return result.rows.filter(dish => {
        if (checkDish(user, dish)) return false;
        if (dish.price > maxPrice) return false;
        if (filters.restaurantId && dish.restaurant_id !== filters.restaurantId) return false;
        if (filters.cuisine && dish.cuisine.toLowerCase() !== filters.cuisine.toLowerCase()) return false;
        if (filters.vegType && dish.veg_type !== filters.vegType) return false;
        if (filters.jainFriendly && !dish.jain_friendly) return false;
        if (filters.minRating && dish.restaurant_rating < filters.minRating) return false;
        if (filters.minSpice != null && dish.spice_level < filters.minSpice) return false;
        if (filters.maxSpice != null && dish.spice_level > filters.maxSpice) return false;
        if (filters.query && !dish.name.toLowerCase().includes(filters.query.toLowerCase())) return false;
        return true;
    }).map(dish => ({
        ...dish,
        etaMinutes: calculateEta(dish, location),
        etaEstimatedFromCity: estimated
    })).filter(dish =>
        filters.maxEta == null || dish.etaMinutes <= filters.maxEta
    ).sort((a, b) => Number(b.rating) - Number(a.rating));
}

module.exports = { findDishes };