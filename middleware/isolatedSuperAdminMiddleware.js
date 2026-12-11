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

    const rawFacilityIds = Array.from(new Set(facilityIds));
    const existingFacilities = rawFacilityIds.length
        ? await prisma.facility.findMany({
              where: { facility_id: { in: rawFacilityIds } },
              select: { facility_id: true },
          })
        : [];

    return {
        facilityIds: existingFacilities.map((f) => f.facility_id),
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

const getOwnedMotherFilter = (facilityIds) => ({
    OR: [
        { facilityEnrollments: { some: { facility_id: { in: facilityIds } } } },
        { user: { facility_id: { in: facilityIds } } },
    ],
});

const isMotherInOwnedFacilities = async (motherOrUserId, facilityIds) => {
    if (!motherOrUserId || !facilityIds.length) return false;
    const match = await prisma.mother.findFirst({
        where: {
            AND: [
                {
                    OR: [
                        { mother_id: motherOrUserId },
                        { user_id: motherOrUserId },
                    ],
                },
                getOwnedMotherFilter(facilityIds),
            ],
        },
        select: { mother_id: true },
    });
    return Boolean(match);
};

const isPregnancyInOwnedFacilities = async (pregnancyId, facilityIds) => {
    if (!pregnancyId || !facilityIds.length) return false;
    const match = await prisma.pregnancy.findFirst({
        where: {
            pregnancy_id: pregnancyId,
            mother: getOwnedMotherFilter(facilityIds),
        },
        select: { pregnancy_id: true },
    });
    return Boolean(match);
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
            if (!facilityIds.length) {
                return res.status(200).json({
                    result: {
                        totalFacilities: 0,
                        totalMothers: 0,
                        activePregnancies: 0,
                        totalReferrals: 0,
                        facilitiesSummary: [],
                    },
                });
            }

            const motherFilter = getOwnedMotherFilter(facilityIds);
            const [facilitiesSummary, totalMothers, activePregnancies, totalReferrals] = await Promise.all([
                prisma.facility.findMany({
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
                }),
                prisma.mother.count({ where: motherFilter }),
                prisma.pregnancy.count({
                    where: {
                        pregnancy_status: { in: ['Active', 'active', 'ACTIVE'] },
                        mother: motherFilter,
                    },
                }),
                prisma.online_Referral.count({
                    where: {
                        OR: [
                            { from_facility_id: { in: facilityIds } },
                            { to_facility_id: { in: facilityIds } },
                        ],
                    },
                }),
            ]);

            return res.status(200).json({
                result: {
                    totalFacilities: facilitiesSummary.length,
                    totalMothers,
                    activePregnancies,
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
            if (!facilityIds.length) {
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
                        facilitiesSummary: [],
                    },
                });
            }

            const motherFilter = getOwnedMotherFilter(facilityIds);
            const [
                totalMothers,
                totalPregnancies,
                activePregnancies,
                completedPregnancies,
                highRiskPregnancies,
                deliveries,
                newborns,
                referrals,
                facilities,
            ] = await Promise.all([
                prisma.mother.count({ where: motherFilter }),
                prisma.pregnancy.count({ where: { mother: motherFilter } }),
                prisma.pregnancy.count({
                    where: {
                        mother: motherFilter,
                        pregnancy_status: { in: ['Active', 'active', 'ACTIVE'] },
                    },
                }),
                prisma.pregnancy.count({
                    where: {
                        mother: motherFilter,
                        pregnancy_status: { in: ['Delivered', 'delivered', 'Completed', 'completed'] },
                    },
                }),
                prisma.pregnancy.count({
                    where: {
                        mother: motherFilter,
                        OR: [
                            { prev_caesarean: true },
                            { consecutive_miscarriages: true },
                            { stillbirth_history: true },
                            { pph_history: true },
                            { has_tb: true },
                            { has_heart_disease: true },
                            { has_diabetes: true },
                            { has_asthma: true },
                            { has_goiter: true },
                            { cdssAlerts: { some: { severity: 'HIGH' } } },
                        ],
                    },
                }),
                prisma.delivery_Outcome.findMany({
                    where: { pregnancy: { mother: motherFilter } },
                    select: {
                        place_of_delivery: true,
                        mode_of_delivery: true,
                        maternal_outcome: true,
                        immediate_breastfeeding: true,
                    },
                }),
                prisma.newborn_Record.findMany({
                    where: { delivery: { pregnancy: { mother: motherFilter } } },
                    select: {
                        status_at_birth: true,
                        sex: true,
                        birth_weight_kg: true,
                        apgar_score: true,
                    },
                }),
                prisma.online_Referral.findMany({
                    where: {
                        OR: [
                            { from_facility_id: { in: facilityIds } },
                            { to_facility_id: { in: facilityIds } },
                        ],
                    },
                    select: {
                        status: true,
                        from_facility_id: true,
                    },
                }),
                prisma.facility.findMany({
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
                    orderBy: { facility_name: 'asc' },
                }),
            ]);

            const placeCounts = {};
            const modeCounts = {};
            let maternalComplicated = 0;
            let breastfeedingCount = 0;

            for (const d of deliveries) {
                const place = d.place_of_delivery || 'Unspecified';
                placeCounts[place] = (placeCounts[place] || 0) + 1;
                const mode = d.mode_of_delivery || 'Unspecified';
                modeCounts[mode] = (modeCounts[mode] || 0) + 1;
                if (d.maternal_outcome && d.maternal_outcome !== 'Alive') {
                    maternalComplicated++;
                }
                if (d.immediate_breastfeeding) {
                    breastfeedingCount++;
                }
            }

            const referralStatusCounts = {};
            for (const r of referrals) {
                const st = (r.status || 'pending').toLowerCase();
                referralStatusCounts[st] = (referralStatusCounts[st] || 0) + 1;
            }

            let liveBirths = 0;
            let stillBirths = 0;
            for (const n of newborns) {
                const status = (n.status_at_birth || '').toLowerCase();
                if (status.includes('still') || status.includes('dead')) {
                    stillBirths++;
                } else {
                    liveBirths++;
                }
            }

            return res.status(200).json({
                result: {
                    kpis: {
                        totalMothers,
                        totalPregnancies,
                        activePregnancies,
                        completedPregnancies,
                        highRiskPregnancies,
                        lowRiskPregnancies: Math.max(0, totalPregnancies - highRiskPregnancies),
                        totalDeliveries: deliveries.length,
                        liveBirths,
                        stillBirths,
                        maternalComplicated,
                        breastfeedingRate: deliveries.length > 0 ? Math.round((breastfeedingCount / deliveries.length) * 100) : 0,
                        totalReferrals: referrals.length,
                    },
                    deliveryPlaces: Object.entries(placeCounts).map(([place, count]) => ({ place, count })),
                    deliveryModes: Object.entries(modeCounts).map(([mode, count]) => ({ mode, count })),
                    referralStatus: referralStatusCounts,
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
            if (!facilityIds.length && !userIds.length) {
                return res.status(200).json({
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
                            connection: 'Operational',
                            lastHealthCheck: new Date().toISOString(),
                        },
                    },
                });
            }

            const motherFilter = facilityIds.length ? getOwnedMotherFilter(facilityIds) : { mother_id: '__none__' };
            const allowedAuditUserIds = Array.from(new Set([ownerUserId, ...userIds]));
            const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

            const [
                staffCount,
                mothersCount,
                pregnanciesCount,
                visitsCount,
                deliveriesCount,
                newbornsCount,
                referralsCount,
                auditLogsCount,
                unsyncedMothers,
                unsyncedPregnancies,
                unsyncedVisits,
                recentAudit24h,
            ] = await Promise.all([
                prisma.user.count({
                    where: {
                        role: { notIn: ['Mother', 'MOTHER'] },
                        OR: [
                            ...(userIds.length ? [{ user_id: { in: userIds } }] : []),
                            ...(facilityIds.length ? [{ facility_id: { in: facilityIds } }] : []),
                        ],
                    },
                }),
                facilityIds.length ? prisma.mother.count({ where: motherFilter }) : 0,
                facilityIds.length ? prisma.pregnancy.count({ where: { mother: motherFilter } }) : 0,
                facilityIds.length ? prisma.prenatalVisit.count({ where: { pregnancy: { mother: motherFilter } } }) : 0,
                facilityIds.length ? prisma.delivery_Outcome.count({ where: { pregnancy: { mother: motherFilter } } }) : 0,
                facilityIds.length ? prisma.newborn_Record.count({ where: { delivery: { pregnancy: { mother: motherFilter } } } }) : 0,
                facilityIds.length
                    ? prisma.online_Referral.count({
                          where: {
                              OR: [
                                  { from_facility_id: { in: facilityIds } },
                                  { to_facility_id: { in: facilityIds } },
                              ],
                          },
                      })
                    : 0,
                prisma.audit_Revision_Log.count({
                    where: {
                        user_id: { in: allowedAuditUserIds },
                        action_type: { not: 'ISOLATED_OWN' },
                    },
                }),
                facilityIds.length ? prisma.mother.count({ where: { ...motherFilter, sync_status: { not: 'synced' } } }) : 0,
                facilityIds.length ? prisma.pregnancy.count({ where: { mother: motherFilter, sync_status: { not: 'synced' } } }) : 0,
                facilityIds.length ? prisma.prenatalVisit.count({ where: { pregnancy: { mother: motherFilter }, sync_status: { not: 'synced' } } }) : 0,
                prisma.audit_Revision_Log.count({
                    where: {
                        user_id: { in: allowedAuditUserIds },
                        action_type: { not: 'ISOLATED_OWN' },
                        client_timestamp: { gte: oneDayAgo },
                    },
                }),
            ]);

            return res.status(200).json({
                result: {
                    tableCounts: {
                        facilities: facilityIds.length,
                        staffUsers: staffCount,
                        mothers: mothersCount,
                        pregnancies: pregnanciesCount,
                        prenatalVisits: visitsCount,
                        deliveries: deliveriesCount,
                        newborns: newbornsCount,
                        referrals: referralsCount,
                        auditLogs: auditLogsCount,
                    },
                    syncTelemetry: {
                        unsyncedTotal: unsyncedMothers + unsyncedPregnancies + unsyncedVisits,
                        unsyncedMothers,
                        unsyncedPregnancies,
                        unsyncedVisits,
                        recentAudit24h,
                    },
                    databaseStatus: {
                        driver: 'PostgreSQL (Prisma)',
                        connection: 'Operational',
                        lastHealthCheck: new Date().toISOString(),
                    },
                },
            });
        }

        if (method === 'GET' && path === '/facility/check-duplicates') {
            if (!facilityIds.length) {
                return res.status(200).json({
                    result: { duplicateSerialCount: 0, flaggedRecords: [] },
                });
            }

            const motherFilter = getOwnedMotherFilter(facilityIds);
            const serialDuplicates = await prisma.mother.groupBy({
                by: ['family_serial_no'],
                where: {
                    ...motherFilter,
                    family_serial_no: { not: null },
                },
                _count: { mother_id: true },
                having: { mother_id: { _count: { gt: 1 } } },
            });

            const duplicateSerials = serialDuplicates.map((d) => d.family_serial_no).filter(Boolean);
            const flaggedRecords = duplicateSerials.length
                ? await prisma.mother.findMany({
                      where: {
                          ...motherFilter,
                          family_serial_no: { in: duplicateSerials },
                      },
                      select: {
                          mother_id: true,
                          family_serial_no: true,
                          birth_date: true,
                          civil_status: true,
                          blood_type: true,
                          user: {
                              select: {
                                  first_name: true,
                                  last_name: true,
                                  phone_number: true,
                                  address: true,
                              },
                          },
                          facilityEnrollments: {
                              select: {
                                  facility: {
                                      select: {
                                          facility_name: true,
                                          type: true,
                                      },
                                  },
                              },
                          },
                      },
                  })
                : [];

            return res.status(200).json({
                result: {
                    duplicateSerialCount: duplicateSerials.length,
                    flaggedRecords,
                },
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

        if (method === 'GET' && path === '/referral/getAll') {
            if (!facilityIds.length) {
                return res.status(200).json({ message: 'Referral records loaded', data: [] });
            }
            const referrals = await prisma.online_Referral.findMany({
                where: {
                    OR: [
                        { from_facility_id: { in: facilityIds } },
                        { to_facility_id: { in: facilityIds } },
                    ],
                },
                include: {
                    fromFacility: {
                        select: { facility_id: true, facility_name: true, address: true, type: true, contact_number: true },
                    },
                    toFacility: {
                        select: { facility_id: true, facility_name: true, address: true, type: true, contact_number: true },
                    },
                    pregnancy: {
                        include: {
                            mother: {
                                include: {
                                    user: {
                                        select: { first_name: true, middle_name: true, last_name: true, address: true, phone_number: true },
                                    },
                                },
                            },
                        },
                    },
                },
                orderBy: { date_referred: 'desc' },
            });
            return res.status(200).json({ message: 'Referral records loaded', data: referrals });
        }

        const facilityScopedMatch = path.match(/^\/facility\/([^/]+)\/(hub|status|reassign-staff|reassign-mother)$/);
        if (facilityScopedMatch) {
            const targetId = decodeURIComponent(facilityScopedMatch[1]);
            if (!facilityIds.includes(targetId)) {
                return res.status(403).json({ error: 'Access Denied. Facility is outside your isolated workspace.' });
            }
            return next();
        }

        const singleFacilityGetMatch = method === 'GET' ? path.match(/^\/facility\/([^/]+)$/) : null;
        if (singleFacilityGetMatch && !['overview', 'getAll', 'municipal-reports', 'database-stats', 'check-duplicates', 'public-list', 'search'].includes(singleFacilityGetMatch[1])) {
            const targetId = decodeURIComponent(singleFacilityGetMatch[1]);
            if (!facilityIds.includes(targetId)) {
                return res.status(403).json({ error: 'Access Denied. Facility is outside your isolated workspace.' });
            }
            return next();
        }

        const facilityResourceGetMatch = method === 'GET'
            ? path.match(/^\/(mother\/active|prenatal-visit\/facility|referral\/get\/facility|appointment\/get\/facility)\/([^/]+)$/)
            : null;
        if (facilityResourceGetMatch) {
            const targetId = decodeURIComponent(facilityResourceGetMatch[2]);
            if (!facilityIds.includes(targetId)) {
                return res.status(403).json({ error: 'Access Denied. Facility is outside your isolated workspace.' });
            }
            return next();
        }

        const motherOversightMatch = method === 'GET'
            ? path.match(/^\/(?:mother\/(?:composite|get|search)|pregnancy\/mother|prenatal-visit\/mother|supplement\/get\/mother|lab-screening\/get\/mother|appointment\/get\/user|self-monitoring\/mother)\/([^/]+)$/) ||
              path.match(/^\/mother\/([^/]+)\/facilities$/)
            : null;
        if (motherOversightMatch) {
            const targetMotherOrUserId = decodeURIComponent(motherOversightMatch[1]);
            const allowed = await isMotherInOwnedFacilities(targetMotherOrUserId, facilityIds);
            if (!allowed) {
                return res.status(403).json({ error: 'Access Denied. Mother record is outside your isolated workspace.' });
            }
            return next();
        }

        const pregnancyOversightMatch = method === 'GET'
            ? path.match(/^\/(?:delivery-outcome\/get\/pregnancy|referral\/get\/pregnancy|prenatal-visit\/pregnancy|supplement\/get\/pregnancy|lab-screening\/get\/pregnancy|pregnancy)\/([^/]+)$/)
            : null;
        if (pregnancyOversightMatch && pregnancyOversightMatch[1] !== 'mother') {
            const targetPregnancyId = decodeURIComponent(pregnancyOversightMatch[1]);
            const allowed = await isPregnancyInOwnedFacilities(targetPregnancyId, facilityIds);
            if (!allowed) {
                return res.status(403).json({ error: 'Access Denied. Pregnancy record is outside your isolated workspace.' });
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
