const db = require('./db');
const restaurants = require('../dataset/twiggy_genie_v1/restaurants.json');
const dishes = require('../dataset/twiggy_genie_v1/dishes.json');

async function seed() {
    const client = await db.connect();

    try {
        await client.query('BEGIN');

        await client.query(`
            INSERT INTO restaurants
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(
                id TEXT, name TEXT, city TEXT, cuisine TEXT,
                description TEXT, lat DOUBLE PRECISION,
                lng DOUBLE PRECISION, rating NUMERIC,
                open_hours TEXT, is_open BOOLEAN,
                price_band INTEGER
            )
            ON CONFLICT (id) DO NOTHING
        `, [JSON.stringify(restaurants)]);

        await client.query(`
            INSERT INTO dishes
            SELECT * FROM jsonb_to_recordset($1::jsonb) AS d(
                id TEXT, restaurant_id TEXT, name TEXT,
                veg_type TEXT, jain_friendly BOOLEAN,
                spice_level INTEGER, allergens TEXT[],
                price INTEGER, prep_minutes INTEGER, rating NUMERIC
            )
            ON CONFLICT (id) DO NOTHING
        `, [JSON.stringify(dishes)]);

        await client.query('COMMIT');
        console.log('Dataset seeded successfully!');
    } catch (error) {
        await client.query('ROLLBACK');
        console.error(error.message);
    } finally {
        client.release();
    }
}

seed().catch(console.error).finally(() => db.end());