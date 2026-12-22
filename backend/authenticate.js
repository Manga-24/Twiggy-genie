const jwt = require('jsonwebtoken');

function authenticate(req, res, next) {
    const header = req.headers.authorization || '';

    if (!header.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Token required' });
    }

    const token = header.slice(7);

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET, {
            algorithms: ['HS256']
        });

        req.userId = decoded.sub;
        next();
    } catch (error) {
        res.status(401).json({ message: 'Invalid or expired token' });
    }
}

module.exports = authenticate;