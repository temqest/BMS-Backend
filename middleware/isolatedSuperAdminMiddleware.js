const jwt = require('jsonwebtoken');

const DEFAULT_ISOLATED_EMAILS = ['screenshot.admin@silang.gov.ph', 'super@manual.com'];

const getIsolatedEmails = () => {
    const raw = process.env.ISOLATED_SUPERADMIN_EMAILS || '';
    const envEmails = raw
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
    return Array.from(new Set([...DEFAULT_ISOLATED_EMAILS, ...envEmails]));
};

const isIsolatedSuperAdminEmail = (email) => {
    if (!email || typeof email !== 'string') return false;
    const isolatedEmails = getIsolatedEmails();
    if (isolatedEmails.length === 0) return false;
    return isolatedEmails.includes(email.trim().toLowerCase());
};

const isSuperAdminRole = (role) => {
    return role === 'SystemAdmin' || role === 'SuperAdmin';
};

const getEmptyResponseForPath = (path) => {
    if (path.startsWith('/facility/overview')) {
        return {
            result: {
                totalFacilities: 0,
                totalMothers: 0,
                activePregnancies: 0,
                totalReferrals: 0,
                facilitiesSummary: [],
            },
        };
    }

    if (path.startsWith('/facility/municipal-reports')) {
        return {
            result: {
                kpis: {
                    totalMothers: 0,
                    totalPregnancies: 0,
                    activePregnancies: 0,
                    completedPregnancies: 0,
                    highRiskPregnancies: 0,
                    lowRiskPregnancies: 0,
                    totalDeliveries: 0,
                    liveBirths: 0,
                    stillBirths: 0,
                    maternalComplicated: 0,
                    breastfeedingRate: 0,
                    totalReferrals: 0,
                },
                deliveryPlaces: [],
                deliveryModes: [],
                referralStatus: {},
                facilitiesSummary: [],
            },
        };
    }

    if (path.startsWith('/facility/database-stats')) {
        return {
            result: {
                tableCounts: {
                    facilities: 0,
                    staffUsers: 0,
                    mothers: 0,
                    pregnancies: 0,
                    prenatalVisits: 0,
                    deliveries: 0,
                    newborns: 0,
                    referrals: 0,
                    auditLogs: 0,
                },
                syncTelemetry: {
                    unsyncedTotal: 0,
                    unsyncedMothers: 0,
                    unsyncedPregnancies: 0,
                    unsyncedVisits: 0,
                    recentAudit24h: 0,
                },
                databaseStatus: {
                    driver: 'PostgreSQL (Prisma)',
                    connection: 'Connected',
                    lastHealthCheck: new Date().toISOString(),
                },
            },
        };
    }

    if (path.startsWith('/facility/check-duplicates')) {
        return {
            result: {
                duplicateSerialCount: 0,
                flaggedRecords: [],
            },
        };
    }

    return {
        result: [],
        data: [],
    };
};

const isolatedSuperAdminGuard = (req, res, next) => {
    const path = req.path || '';
    if (path.startsWith('/auth') || path.startsWith('/health')) {
        return next();
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return next();
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
        return next();
    }

    const token = authHeader.split(' ')[1];
    let decoded;
    try {
        decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    } catch {
        return next();
    }

    if (!decoded || decoded.isolated !== true || !isSuperAdminRole(decoded.role)) {
        return next();
    }

    if (req.method !== 'GET') {
        return res.status(403).json({
            error: 'This isolated SuperAdmin account is read-only and cannot connect to or modify facility data.',
        });
    }

    return res.status(200).json(getEmptyResponseForPath(path));
};

module.exports = {
    isIsolatedSuperAdminEmail,
    isolatedSuperAdminGuard,
};
