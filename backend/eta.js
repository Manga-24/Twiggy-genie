function distanceKm(lat1, lng1, lat2, lng2) {
    const rad = n => n * Math.PI / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);

    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
        Math.sin(dLng / 2) ** 2;

    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function calculateEta(dish, destination) {
    const distance = distanceKm(
        dish.lat, dish.lng, destination.lat, destination.lng
    );
    const travelMinutes = Math.ceil(distance / 20 * 60);
    return dish.prep_minutes + travelMinutes;
}

module.exports = { distanceKm, calculateEta };