const jwt = require('jsonwebtoken');
const prisma = require('../util/db');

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

const getOwnedIds = async (ownerUserId) => {
    const logs = await prisma.audit_Revision_Log.findMany({
        where: {
            user_id: ownerUserId,
            action_type: 'ISOLATED_OWN',
        },
        select: {
            table_name: true,
            new_state: true,
        },
    });

    const facilityIds = [];
    const userIds = [];

    for (const log of logs) {
        if (!log.new_state) continue;
        if (log.table_name === 'Facility') facilityIds.push(log.new_state);
        if (log.table_name === 'User') userIds.push(log.new_state);
    }

    return {
        facilityIds: Array.from(new Set(facilityIds)),
        userIds: Array.from(new Set(userIds)),
    };
};

const recordOwnership = async (ownerUserId, tableName, recordId) => {
    if (!ownerUserId || !recordId) return;
    try {
        await prisma.audit_Revision_Log.create({
            data: {
                user_id: ownerUserId,
                table_name: tableName,
                action_type: 'ISOLATED_OWN',
                new_state: String(recordId),
            },
        });
    } catch {}
};

const wrapCreateResponse = (res, ownerUserId, tableName) => {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
        if (res.statusCode >= 200 && res.statusCode < 300 && body) {
            const recordId =
                tableName === 'Facility'
                    ? body?.result?.facility_id || body?.facility?.facility_id
                    : body?.user?.user_id || body?.result?.user_id;
            if (recordId) {
                recordOwnership(ownerUserId, tableName, recordId);
            }
        }
        return originalJson(body);
    };
};

const isolatedSuperAdminGuard = async (req, res, next) => {
    const path = req.path || '';
    if (path.startsWith('/health')) {
        return next();
    }

    const isAllowedAuthPassThrough =
        path.startsWith('/auth') &&
        path !== '/auth/create-staff' &&
        path !== '/auth/staff';

    if (isAllowedAuthPassThrough) {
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

    const ownerUserId = decoded.user_id;
    const method = req.method;

    try {
        if (method === 'POST' && path === '/facility/register') {
            wrapCreateResponse(res, ownerUserId, 'Facility');
            return next();
        }

        if (method === 'POST' && path === '/auth/create-staff') {
            const { facilityIds } = await getOwnedIds(ownerUserId);
            const targetFacilityId = req.body?.facility_id;
            if (targetFacilityId && !facilityIds.includes(targetFacilityId)) {
                return res.status(403).json({ error: 'Access Denied. You can only assign staff to your own facilities.' });
            }
            wrapCreateResponse(res, ownerUserId, 'User');
            return next();
        }

        const { facilityIds, userIds } = await getOwnedIds(ownerUserId);

        if (method === 'GET' && path === '/facility/overview') {
            const facilitiesSummary = facilityIds.length
                ? await prisma.facility.findMany({
                      where: { facility_id: { in: facilityIds } },
                      select: {
                          facility_id: true,
                          facility_name: true,
                          type: true,
                          address: true,
                          _count: {
                              select: {
                                  users: true,
                                  appointments: true,
                                  motherEnrollments: true,
                                  onlineReferralsFrom: true,
                                  onlineReferralsTo: true,
                              },
                          },
                      },
                      orderBy: { facility_name: 'asc' },
                  })
                : [];

            const totalMothers = facilitiesSummary.reduce((sum, f) => sum + (f._count?.motherEnrollments || 0), 0);
            const totalReferrals = facilitiesSummary.reduce(
                (sum, f) => sum + (f._count?.onlineReferralsFrom || 0) + (f._count?.onlineReferralsTo || 0),
                0
            );

            return res.status(200).json({
                result: {
                    totalFacilities: facilitiesSummary.length,
                    totalMothers,
                    activePregnancies: 0,
                    totalReferrals,
                    facilitiesSummary,
                },
            });
        }

        if (method === 'GET' && path === '/facility/getAll') {
            const facilities = facilityIds.length
                ? await prisma.facility.findMany({
                      where: { facility_id: { in: facilityIds } },
                      orderBy: { facility_name: 'asc' },
                  })
                : [];
            return res.status(200).json({ result: facilities });
        }

        if (method === 'GET' && path === '/facility/municipal-reports') {
            const facilities = facilityIds.length
                ? await prisma.facility.findMany({
                      where: { facility_id: { in: facilityIds } },
                      select: {
                          facility_id: true,
                          facility_name: true,
                          type: true,
                          _count: {
                              select: {
                                  motherEnrollments: true,
                                  onlineReferralsFrom: true,
                                  appointments: true,
                              },
                          },
                      },
                  })
                : [];

            return res.status(200).json({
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
                    facilitiesSummary: facilities.map((f) => ({
                        facility_id: f.facility_id,
                        facility_name: f.facility_name,
                        type: f.type,
                        enrolledMothers: f._count.motherEnrollments,
                        referralsSent: f._count.onlineReferralsFrom,
                        appointments: f._count.appointments,
                    })),
                },
            });
        }

        if (method === 'GET' && path === '/facility/database-stats') {
            const staffCount =
                facilityIds.length || userIds.length
                    ? await prisma.user.count({
                          where: {
                              role: { not: 'Mother' },
                              OR: [
                                  ...(userIds.length ? [{ user_id: { in: userIds } }] : []),
                                  ...(facilityIds.length ? [{ facility_id: { in: facilityIds } }] : []),
                              ],
                          },
                      })
                    : 0;

            return res.status(200).json({
                result: {
                    tableCounts: {
                        facilities: facilityIds.length,
                        staffUsers: staffCount,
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
            });
        }

        if (method === 'GET' && path === '/facility/check-duplicates') {
            return res.status(200).json({
                result: { duplicateSerialCount: 0, flaggedRecords: [] },
            });
        }

        if (method === 'GET' && (path === '/user/facility' || path === '/auth/staff')) {
            if (!facilityIds.length && !userIds.length) {
                return res.status(200).json({ result: [], data: [] });
            }

            const { facility_id, role, is_active } = req.query || {};
            const where = {
                role: { not: 'Mother' },
                OR: [
                    ...(userIds.length ? [{ user_id: { in: userIds } }] : []),
                    ...(facilityIds.length ? [{ facility_id: { in: facilityIds } }] : []),
                ],
            };

            if (facility_id && facility_id !== 'all') {
                if (!facilityIds.includes(String(facility_id))) {
                    return res.status(200).json({ result: [], data: [] });
                }
                where.facility_id = String(facility_id);
            }
            if (role && role !== 'all') {
                where.role = { equals: String(role), mode: 'insensitive' };
            }
            if (is_active && is_active !== 'all') {
                where.is_active = String(is_active) === 'true';
            }

            const staff = await prisma.user.findMany({
                where,
                select: {
                    user_id: true,
                    facility_id: true,
                    first_name: true,
                    middle_name: true,
                    last_name: true,
                    role: true,
                    phone_number: true,
                    email: true,
                    address: true,
                    profile_url: true,
                    is_active: true,
                    updated_at: true,
                    facility: {
                        select: {
                            facility_id: true,
                            facility_name: true,
                            type: true,
                        },
                    },
                },
                orderBy: { first_name: 'asc' },
            });

            return res.status(200).json({ result: staff, data: staff });
        }

        if (method === 'GET' && path.startsWith('/audit-trail')) {
            const allowedUserIds = Array.from(new Set([ownerUserId, ...userIds]));
            const logs = await prisma.audit_Revision_Log.findMany({
                where: {
                    user_id: { in: allowedUserIds },
                    action_type: { not: 'ISOLATED_OWN' },
                },
                include: {
                    user: {
                        select: {
                            first_name: true,
                            last_name: true,
                            role: true,
                            email: true,
                            facility: {
                                select: {
                                    facility_name: true,
                                    type: true,
                                },
                            },
                        },
                    },
                },
                orderBy: { client_timestamp: 'desc' },
                take: 150,
            });
            return res.status(200).json({ result: logs, data: logs });
        }

        const facilityScopedMatch = path.match(/^\/facility\/([^/]+)\/(hub|status|reassign-staff|reassign-mother)$/);
        if (facilityScopedMatch) {
            const targetId = decodeURIComponent(facilityScopedMatch[1]);
            if (!facilityIds.includes(targetId)) {
                return res.status(403).json({ error: 'Access Denied. Facility is outside your isolated workspace.' });
            }
            return next();
        }

        if (method === 'PUT' && path === '/facility/update') {
            if (!facilityIds.includes(req.body?.facility_id)) {
                return res.status(403).json({ error: 'Access Denied. Facility is outside your isolated workspace.' });
            }
            return next();
        }

        const deleteFacilityMatch = path.match(/^\/facility\/delete\/([^/]+)$/);
        if (method === 'DELETE' && deleteFacilityMatch) {
            const targetId = decodeURIComponent(deleteFacilityMatch[1]);
            if (!facilityIds.includes(targetId)) {
                return res.status(403).json({ error: 'Access Denied. Facility is outside your isolated workspace.' });
            }
            return next();
        }

        const userScopedMatch = path.match(/^\/user\/([^/]+)(\/|$)/);
        if (userScopedMatch && userScopedMatch[1] !== 'profile' && userScopedMatch[1] !== 'push-token') {
            const targetUserId = decodeURIComponent(userScopedMatch[1]);
            const isOwnedStaff = userIds.includes(targetUserId);
            if (!isOwnedStaff && facilityIds.length) {
                const staffRecord = await prisma.user.findUnique({
                    where: { user_id: targetUserId },
                    select: { facility_id: true },
                });
                if (staffRecord && staffRecord.facility_id && facilityIds.includes(staffRecord.facility_id)) {
                    return next();
                }
            }
            if (!isOwnedStaff) {
                return res.status(403).json({ error: 'Access Denied. Staff account is outside your isolated workspace.' });
            }
            return next();
        }

        if (method === 'GET') {
            return res.status(200).json({ result: [], data: [] });
        }

        return next();
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    isIsolatedSuperAdminEmail,
    isolatedSuperAdminGuard,
};
