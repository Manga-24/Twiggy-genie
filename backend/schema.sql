CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    address TEXT,
    city TEXT NOT NULL,
    diet TEXT NOT NULL CHECK
        (diet IN ('veg', 'nonveg', 'jain', 'eggetarian')),
    allergens TEXT[] NOT NULL DEFAULT '{}',
    default_budget INTEGER NOT NULL DEFAULT 500
        CHECK (default_budget > 0),
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description TEXT,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    rating NUMERIC(2,1) NOT NULL,
    open_hours TEXT,
    is_open BOOLEAN NOT NULL,
    price_band INTEGER
);

CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    jain_friendly BOOLEAN NOT NULL,
    spice_level INTEGER NOT NULL,
    allergens TEXT[] NOT NULL DEFAULT '{}',
    price INTEGER NOT NULL CHECK (price >= 0),
    prep_minutes INTEGER NOT NULL,
    rating NUMERIC(2,1) NOT NULL
);

-- Prevent unintended access through Supabase's public API.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE dishes ENABLE ROW LEVEL SECURITY;

SELECT
  (SELECT COUNT(*) FROM restaurants) AS restaurants,
  (SELECT COUNT(*) FROM dishes) AS dishes;

CREATE TABLE IF NOT EXISTS carts (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cart_items (
    user_id UUID REFERENCES carts(user_id) ON DELETE CASCADE,
    dish_id TEXT REFERENCES dishes(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (user_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    cart_version BIGINT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    total INTEGER NOT NULL CHECK (total >= 0),
    status TEXT NOT NULL DEFAULT 'PLACED' CHECK (status IN (
        'PLACED', 'ACCEPTED', 'PREPARING',
        'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
    )),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    dish_id TEXT REFERENCES dishes(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    PRIMARY KEY (order_id, dish_id)
);

ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

SELECT
  ARRAY(SELECT DISTINCT veg_type FROM dishes) AS diets,
  ARRAY(SELECT DISTINCT unnest(allergens) FROM dishes) AS allergens;

SELECT d.id, d.name, d.price
FROM dishes d JOIN restaurants r
ON d.restaurant_id = r.id
WHERE r.city = 'Hyderabad'
AND r.is_open = true AND d.veg_type = 'veg'
AND NOT ('peanut' = ANY(d.allergens))
AND d.price <= 300
LIMIT 5;

SELECT d.id, d.name, d.price
FROM dishes d JOIN restaurants r
ON d.restaurant_id = r.id
WHERE r.city = 'Hyderabad'
AND r.is_open = true
AND d.veg_type = 'veg'
AND NOT ('peanut' = ANY(d.allergens))
ORDER BY d.price ASC LIMIT 1;

ALTER TABLE confirmations
ADD COLUMN IF NOT EXISTS total INTEGER NOT NULL DEFAULT 0;

ALTER TABLE confirmations
ADD COLUMN IF NOT EXISTS first_confirmed_at TIMESTAMPTZ;

ALTER TABLE confirmations
ADD COLUMN IF NOT EXISTS total INTEGER NOT NULL DEFAULT 0;

ALTER TABLE confirmations
ADD COLUMN IF NOT EXISTS first_confirmed_at TIMESTAMPTZ;