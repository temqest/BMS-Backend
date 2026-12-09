const prisma = require('../../util/db');
const { Prisma } = require('@prisma/client');
const validate = require('../../util/validation');
const crypto = require('crypto');
const { updateWithMVCC } = require('../../services/conflicResolution');
const { cancelOpenFacilityAppointmentsOnTransfer } = require('../../services/facilityTransferAccess');

const referralPinAttempts = new Map();

function checkReferralLockout(refId) {
    const record = referralPinAttempts.get(refId);

    if (!record) return { isLocked: false };

    const now = Date.now();

    if (record.lockedUntil && now < record.lockedUntil) {
        const minutesLeft = Math.ceil((record.lockedUntil - now) / 60000);
        return { isLocked: true, minutesLeft };
    }

    if (record.lockedUntil && now >= record.lockedUntil) {
        referralPinAttempts.delete(refId);
        return { isLocked: false };
    }

    return { isLocked: false };
}

function recordFailedReferralPin(refId) {
    const now = Date.now();
    const record = referralPinAttempts.get(refId) || { count: 0 };

    record.count += 1;

    if (record.count >= 5) {
        record.lockedUntil = now + 15 * 60 * 1000;
    }

    referralPinAttempts.set(refId, record);
    return record;
}

function clearReferralPin(refId) {
    referralPinAttempts.delete(refId);
}

const generatePin = {

    async generateUniquePin() {
        const pin = Math.floor(100000 + Math.random() * 900000);

        const existingPin = await prisma.online_Referral.findFirst({
            where: { shared_pin: pin.toString() },
        });

        if (existingPin) {
            return this.generateUniquePin();
        }

        return pin.toString();
    },

};

const createSecuredLink = {

    async generateLink() {
        const SITE_URL = process.env.SITE_URL || "http://localhost:5173";
        const unique_id = crypto.randomUUID();

        return `${SITE_URL}/referral/${unique_id}`;
    },

};

const createReferral = async (req, res, next) => {
    try {
        const {
            pregnancy_id: rawPregnancyId,
            mother_id,
            from_facility_id,
            to_facility_id,
            external_facility_name,
            reason,
        } = req.body;

        if ((!rawPregnancyId && !mother_id) || !from_facility_id || !reason) {
            return res.status(400).json({ error: "Missing required fields, please check your input" });
        }

        if (!to_facility_id && !external_facility_name) {
            return res.status(400).json({ error: "Please specify where this referral is going (select facility or enter external name)" });
        }

        if (to_facility_id && to_facility_id === from_facility_id) {
            return res.status(400).json({ error: "Destination facility cannot be the same as the originating facility" });
        }

        if (req.user?.role !== 'SystemAdmin' && from_facility_id !== req.user?.facility_id) {
            return res.status(403).json({ error: "Access denied. Referrals must originate from your facility." });
        }

        let pregnancy = null;
        let resolvedPregnancyId = rawPregnancyId;

        if (resolvedPregnancyId && !resolvedPregnancyId.startsWith("temp-") && !resolvedPregnancyId.startsWith("mock-")) {
            pregnancy = await prisma.pregnancy.findUnique({
                where: { pregnancy_id: resolvedPregnancyId },
                include: {
                    mother: {
                        include: {
                            user: true,
                            facilityEnrollments: true,
                        }
                    }
                }
            });
        }

        const effectiveMotherId = mother_id || req.body.motherId;

        if (!pregnancy && effectiveMotherId) {
            const motherRecord = await prisma.mother.findFirst({
                where: { OR: [{ mother_id: effectiveMotherId }, { user_id: effectiveMotherId }] },
                include: { user: true, facilityEnrollments: true }
            });
            if (motherRecord) {
                pregnancy = await prisma.pregnancy.findFirst({
                    where: { mother_id: motherRecord.mother_id, pregnancy_status: "Active" },
                    orderBy: { date_of_registration: 'desc' },
                    include: {
                        mother: {
                            include: {
                                user: true,
                                facilityEnrollments: true,
                            }
                        }
                    }
                }) || await prisma.pregnancy.findFirst({
                    where: { mother_id: motherRecord.mother_id },
                    orderBy: { date_of_registration: 'desc' },
                    include: {
                        mother: {
                            include: {
                                user: true,
                                facilityEnrollments: true,
                            }
                        }
                    }
                });

                if (!pregnancy) {
                    pregnancy = await prisma.pregnancy.create({
                        data: {
                            mother_id: motherRecord.mother_id,
                            date_of_registration: new Date(),
                            lmp_date: new Date(),
                            gravida: 1,
                            parity: 0,
                            age_group: "Adult",
                            pregnancy_status: "Referred",
                            sync_status: "synced"
                        },
                        include: {
                            mother: {
                                include: {
                                    user: true,
                                    facilityEnrollments: true,
                                }
                            }
                        }
                    });
                }
                if (pregnancy) {
                    resolvedPregnancyId = pregnancy.pregnancy_id;
                }
            }
        }

        const [fromFacility, toFacility] = await Promise.all([
            prisma.facility.findUnique({ where: { facility_id: from_facility_id } }),
            to_facility_id ? prisma.facility.findUnique({ where: { facility_id: to_facility_id } }) : Promise.resolve(true),
        ]);

        if (!pregnancy) {
            return res.status(404).json({ error: "Pregnancy record not found" });
        }

        if (!fromFacility) {
            return res.status(404).json({ error: "Origin facility not found" });
        }

        if (to_facility_id && !toFacility) {
            return res.status(404).json({ error: "Destination facility not found" });
        }

        if (req.user?.role !== 'SystemAdmin') {
            const mother = pregnancy.mother;
            const isHomeFacility = mother?.user?.facility_id === from_facility_id;
            const isEnrolled = Array.isArray(mother?.facilityEnrollments) && mother.facilityEnrollments.some(
                e => e.facility_id === from_facility_id && (e.status === 'Active' || !e.status)
            );
            const isAssignedOrCreatedByStaff = mother?.assigned_worker_id === req.user?.user_id || mother?.created_by_id === req.user?.user_id;

            if (!isHomeFacility && !isEnrolled && !isAssignedOrCreatedByStaff) {
                return res.status(403).json({ error: "Access denied. Patient is not registered or enrolled in your facility." });
            }
        }

        const secure_link = await createSecuredLink.generateLink();
        const shared_pin = await generatePin.generateUniquePin();

        const newReferral = await prisma.online_Referral.create({
            data: {
                pregnancy_id: resolvedPregnancyId,
                from_facility_id: from_facility_id,
                to_facility_id: to_facility_id ? to_facility_id : null,
                external_facility_name: external_facility_name ? external_facility_name : null,
                reason: reason,
                secure_link: secure_link,
                shared_pin: shared_pin,
            },
        });

        if (to_facility_id) {
            try {
                const destStaff = await prisma.user.findMany({
                    where: {
                        facility_id: to_facility_id,
                        role: { in: ['Admin', 'Doctor', 'Midwife', 'Nurse', 'HealthcareStaff', 'FacilityAdmin', 'Worker'] }
                    },
                    select: { user_id: true }
                });

                if (destStaff.length > 0) {
                    const fromName = fromFacility.facility_name || "A health facility";
                    const notifPromises = destStaff.map(staff =>
                        prisma.notification.create({
                            data: {
                                user_id: staff.user_id,
                                notification_type: 'Referral',
                                notification_message: `Inbound referral received from ${fromName}. PIN: ${shared_pin}`,
                                notification_date: new Date()
                            }
                        }).catch(() => {})
                    );
                    await Promise.allSettled(notifPromises);
                }
            } catch (notifErr) {
                console.warn('[Referral] Destination staff notification notice:', notifErr?.message || notifErr);
            }
        }

        return res.status(201).json({
            message: "Referral created successfully",
            data: newReferral,
        });

    } catch (error) {
        return next(error);
    }
};

const getAllReferrals = async (req, res, next) => {
    try {
        const userRole = req.user?.role;
        const currentUserId = req.user?.user_id || req.user?.id;
        const staffFacilityId = req.user?.facility_id;
        const isSystemAdmin = userRole === 'SystemAdmin';

        let whereClause;
        if (isSystemAdmin) {
            whereClause = Prisma.sql`1=1`;
        } else if (staffFacilityId) {
            whereClause = Prisma.sql`(
                r.from_facility_id = ${staffFacilityId}
                OR r.to_facility_id = ${staffFacilityId}
                OR m.assigned_worker_id = ${currentUserId}
                OR m.created_by_id = ${currentUserId}
            )`;
        } else {
            whereClause = Prisma.sql`(
                m.assigned_worker_id = ${currentUserId}
                OR m.created_by_id = ${currentUserId}
            )`;
        }

        const referrals = await prisma.$queryRaw`
            SELECT 
                r.*,
                json_build_object(
                    'facility_id', ff.facility_id,
                    'facility_name', ff.facility_name,
                    'address', ff.address,
                    'type', ff.type,
                    'contact_number', ff.contact_number
                ) AS "fromFacility",
                CASE 
                    WHEN tf.facility_id IS NOT NULL THEN json_build_object(
                        'facility_id', tf.facility_id,
                        'facility_name', tf.facility_name,
                        'address', tf.address,
                        'type', tf.type,
                        'contact_number', tf.contact_number
                    )
                    ELSE NULL 
                END AS "toFacility",
                CASE 
                    WHEN p.pregnancy_id IS NOT NULL THEN json_build_object(
                        'pregnancy_id', p.pregnancy_id,
                        'mother_id', p.mother_id,
                        'gravida', p.gravida,
                        'parity', p.parity,
                        'lmp_date', p.lmp_date,
                        'edd_date', p.edd_date,
                        'pregnancy_status', p.pregnancy_status,
                        'mother', json_build_object(
                            'mother_id', m.mother_id,
                            'family_serial_no', m.family_serial_no,
                            'birth_date', m.birth_date,
                            'age', m.age,
                            'civil_status', m.civil_status,
                            'blood_type', m.blood_type,
                            'user', json_build_object(
                                'first_name', u.first_name,
                                'middle_name', u.middle_name,
                                'last_name', u.last_name,
                                'address', u.address,
                                'phone_number', u.phone_number
                            )
                        ),
                        'prenatalVisits', (
                            SELECT COALESCE(json_agg(pv_row), '[]'::json)
                            FROM (
                                SELECT * FROM "PrenatalVisit" pv 
                                WHERE pv.pregnancy_id = p.pregnancy_id 
                                ORDER BY pv.visit_date DESC 
                                LIMIT 1
                            ) pv_row
                        ),
                        'cdssAlerts', (
                            SELECT COALESCE(json_agg(ca_row), '[]'::json)
                            FROM (
                                SELECT * FROM "CDSS_Alert" ca 
                                WHERE ca.pregnancy_id = p.pregnancy_id AND ca.is_resolved = false
                                ORDER BY ca.updated_at DESC
                            ) ca_row
                        )
                    )
                    ELSE NULL 
                END AS "pregnancy"
            FROM "Online_Referral" r
            LEFT JOIN "Facility" ff ON r.from_facility_id = ff.facility_id
            LEFT JOIN "Facility" tf ON r.to_facility_id = tf.facility_id
            LEFT JOIN "Pregnancy" p ON r.pregnancy_id = p.pregnancy_id
            LEFT JOIN "Mother" m ON p.mother_id = m.mother_id
            LEFT JOIN "User" u ON m.user_id = u.user_id
            WHERE ${whereClause}
            ORDER BY r.date_referred DESC;
        `;

        return res.status(200).json({
            message: "Referral records loaded",
            data: referrals,
        });

    } catch (error) {
        return next(error);
    }
};

const getReferralById = async (req, res, next) => {
    try {
        const { id } = req.params;

        const referral = await prisma.online_Referral.findUnique({
            where: { referral_id: id },
            include: {
                pregnancy: {
                    include: {
                        mother: {
                            include: {
                                user: true,
                            },
                        },
                        prenatalVisits: {
                            orderBy: { visit_date: 'desc' },
                            take: 1,
                        },
                        cdssAlerts: {
                            where: { is_resolved: false },
                            orderBy: { updated_at: 'desc' },
                        },
                        deliveryOutcomes: {
                            include: {
                                newbornRecords: true,
                                postpartumVisits: {
                                    orderBy: { visit_date: 'desc' },
                                },
                            },
                            orderBy: { delivery_date: 'desc' },
                        },
                    },
                },
                fromFacility: true,
                toFacility: true,
            },
        });

        if (!referral) {
            return res.status(404).json({ error: "Referral not found" });
        }

        return res.status(200).json({
            message: "Referral details fetched",
            data: referral,
        });

    } catch (error) {
        return next(error);
    }
};

const updateReferral = async (req, res, next) => {
    try {
        const { referral_id } = req.params;
        const {
            pregnancy_id,
            from_facility_id,
            to_facility_id,
            external_facility_name,
            reason,
            status,
            is_completed,
        } = req.body;

        if (!referral_id) {
            return res.status(400).json({ error: "Missing referral ID" });
        }

        if (!(await validate.isOnlineReferralExist(referral_id))) {
            return res.status(404).json({ error: "Referral record not found" });
        }

        if (pregnancy_id && !(await validate.isPregnancyExist(pregnancy_id))) {
            return res.status(404).json({ error: "Pregnancy record not found" });
        }

        if (from_facility_id && !(await validate.isFacilityExist(from_facility_id))) {
            return res.status(404).json({ error: "Origin facility not found" });
        }

        if (to_facility_id && !(await validate.isFacilityExist(to_facility_id))) {
            return res.status(404).json({ error: "Destination facility not found" });
        }

        const { strategy, version, ...clientData } = req.body;

        const mvccResult = await updateWithMVCC('online_Referral', referral_id, { version, ...clientData }, {
            strategy,
            userId: req.user?.user_id || req.user?.id
        });

        if (!mvccResult.resolved) {
            return res.status(409).json({
                error: "Conflict detected, manual review is needed",
                details: mvccResult
            });
        }

        return res.status(200).json({
            message: "Referral updated",
            data: mvccResult.record,
            strategyUsed: mvccResult.strategyUsed
        });

    } catch (error) {
        return next(error);
    }
};

const respondToReferral = async (req, res, next) => {
    try {
        const { referral_id } = req.params;
        const { status, response_notes, outcome, is_completed, strategy, version } = req.body;

        if (!referral_id || !status) {
            return res.status(400).json({ error: "Missing required fields" });
        }

        const existingReferral = await prisma.online_Referral.findUnique({
            where: { referral_id: referral_id }
        });

        if (!existingReferral) {
            return res.status(404).json({ error: "Referral record not found" });
        }

        const userFacilityId = req.user?.facility_id;
        const isSystemAdmin = req.user?.role === 'SystemAdmin';
        const isDestination = Boolean(userFacilityId && existingReferral.to_facility_id === userFacilityId);
        const isOrigin = Boolean(userFacilityId && existingReferral.from_facility_id === userFacilityId);

        const normalizedStatus = status.toLowerCase();

        if (['accepted', 'admitted', 'rejected', 'declined', 'completed'].includes(normalizedStatus)) {
            if (!isSystemAdmin && !isDestination) {
                return res.status(403).json({
                    error: "Access denied. Only the receiving destination facility can accept, decline or complete this referral."
                });
            }
        }

        const mvccResult = await updateWithMVCC('online_Referral', referral_id, {
            version,
            status: status,
            ...(response_notes !== undefined && { response_notes: response_notes }),
            ...(outcome !== undefined && { outcome: outcome }),
            is_completed: is_completed !== undefined ? is_completed : (status === "completed" || status === "accepted" || status === "admitted"),
            date_responded: new Date(),
        }, {
            strategy,
            userId: req.user?.user_id || req.user?.id
        });

        if (!mvccResult.resolved) {
            return res.status(409).json({
                error: "Conflict detected, manual review is needed",
                details: mvccResult
            });
        }

        if (['accepted', 'admitted'].includes(normalizedStatus) && existingReferral.to_facility_id) {
            try {
                const [pregnancy, toFacility] = await Promise.all([
                    prisma.pregnancy.findUnique({
                        where: { pregnancy_id: existingReferral.pregnancy_id },
                        select: {
                            mother_id: true,
                            mother: { select: { user_id: true } }
                        }
                    }),
                    prisma.facility.findUnique({
                        where: { facility_id: existingReferral.to_facility_id },
                        select: { facility_name: true }
                    })
                ]);

                if (pregnancy?.mother_id) {
                    await prisma.$transaction(async (tx) => {
                        await tx.mother_Facility_Enrollment.upsert({
                            where: {
                                mother_id_facility_id: {
                                    mother_id: pregnancy.mother_id,
                                    facility_id: existingReferral.to_facility_id
                                }
                            },
                            update: {
                                status: 'Active',
                                notes: `Automatically enrolled via accepted referral #${referral_id}`
                            },
                            create: {
                                mother_id: pregnancy.mother_id,
                                facility_id: existingReferral.to_facility_id,
                                status: 'Active',
                                notes: `Automatically enrolled via accepted referral #${referral_id}`
                            }
                        });
                        await tx.mother_Facility_Enrollment.updateMany({
                            where: {
                                mother_id: pregnancy.mother_id,
                                facility_id: existingReferral.from_facility_id,
                                status: 'Active'
                            },
                            data: {
                                status: 'Transferred',
                                notes: `Transferred to facility #${existingReferral.to_facility_id} via referral #${referral_id}`
                            }
                        });
                        await cancelOpenFacilityAppointmentsOnTransfer(tx, {
                            userId: pregnancy.mother?.user_id,
                            sourceFacilityId: existingReferral.from_facility_id,
                            targetFacilityId: existingReferral.to_facility_id,
                            targetFacilityName: toFacility?.facility_name || 'receiving facility',
                            reasonVerb: 'referred & admitted to',
                        });
                    });
                }
            } catch (enrollErr) {
                console.warn("Failed to auto-enroll mother on referral acceptance:", enrollErr.message);
            }
        }

        return res.status(200).json({
            message: "Referral response saved successfully",
            data: mvccResult.record,
            strategyUsed: mvccResult.strategyUsed
        });

    } catch (error) {
        return next(error);
    }
};

const deleteReferral = async (req, res, next) => {
    try {
        const { referral_id } = req.params;

        if (!referral_id) {
            return res.status(400).json({ error: "Missing referral ID" });
        }

        const existing = await prisma.online_Referral.findUnique({
            where: { referral_id: referral_id },
        });

        if (!existing) {
            return res.status(404).json({ error: "Referral record not found" });
        }

        if (req.user?.role !== 'SystemAdmin' && existing.from_facility_id !== req.user?.facility_id) {
            return res.status(403).json({ error: "Access denied. You can only delete referrals originating from your facility." });
        }

        await prisma.online_Referral.delete({
            where: { referral_id: referral_id },
        });

        return res.status(200).json({
            message: "Referral deleted",
        });

    } catch (error) {
        return next(error);
    }
};

const getReferralByFacility = async (req, res, next) => {
    try {
        const { facility_id } = req.params;

        if (!facility_id) {
            return res.status(400).json({ error: "Missing facility ID" });
        }

        const userRole = req.user?.role;
        const currentUserId = req.user?.user_id || req.user?.id;
        const isSystemAdmin = userRole === 'SystemAdmin' || userRole === 'SuperAdmin';
        const isAdmin = ['Admin', 'Administrator', 'FacilityAdmin'].includes(userRole);

        if (!isSystemAdmin && req.user?.facility_id !== facility_id) {
            return res.status(403).json({ error: "Access denied. Cannot view referrals for another facility." });
        }

        if (!(await validate.isFacilityExist(facility_id))) {
            return res.status(404).json({ error: "Facility not found" });
        }

        let whereCondition = {
            OR: [
                { from_facility_id: facility_id },
                { to_facility_id: facility_id }
            ]
        };

        if (!isSystemAdmin && !isAdmin && currentUserId) {
            whereCondition = {
                AND: [
                    {
                        OR: [
                            { from_facility_id: facility_id },
                            { to_facility_id: facility_id }
                        ]
                    },
                    {
                        OR: [
                            { pregnancy: { mother: { assigned_worker_id: currentUserId } } },
                            { pregnancy: { mother: { created_by_id: currentUserId } } },
                            { pregnancy: { mother: { user_id: currentUserId } } },
                        ]
                    }
                ]
            };
        }

        const referralList = await prisma.online_Referral.findMany({
            where: whereCondition,
            include: {
                pregnancy: {
                    include: {
                        mother: {
                            include: {
                                user: true,
                            },
                        },
                        prenatalVisits: {
                            orderBy: { visit_date: 'desc' },
                            take: 1,
                        },
                        cdssAlerts: {
                            where: { is_resolved: false },
                            orderBy: { updated_at: 'desc' },
                        },
                        deliveryOutcomes: {
                            include: {
                                newbornRecords: true,
                                postpartumVisits: {
                                    orderBy: { visit_date: 'desc' },
                                },
                            },
                            orderBy: { delivery_date: 'desc' },
                        },
                    },
                },
                fromFacility: true,
                toFacility: true,
            },
            orderBy: { date_referred: 'desc' }
        });

        return res.status(200).json({
            message: "Referrals list retrieved",
            data: referralList
        });

    } catch (error) {
        return next(error);
    }
};

const getAllReferralByPregnancy = async (req, res, next) => {
    try {
        const { pregnancy_id } = req.params;

        if (!pregnancy_id) {
            return res.status(400).json({ error: "Missing pregnancy ID" });
        }

        if (!(await validate.isPregnancyExist(pregnancy_id))) {
            return res.status(404).json({ error: "Pregnancy record not found" });
        }

        const referralList = await prisma.online_Referral.findMany({
            where: { pregnancy_id: pregnancy_id },
            include: {
                pregnancy: {
                    include: {
                        mother: {
                            include: {
                                user: true,
                            },
                        },
                        prenatalVisits: {
                            orderBy: { visit_date: 'desc' },
                            take: 1,
                        },
                        cdssAlerts: {
                            where: { is_resolved: false },
                            orderBy: { updated_at: 'desc' },
                        },
                        deliveryOutcomes: {
                            include: {
                                newbornRecords: true,
                                postpartumVisits: {
                                    orderBy: { visit_date: 'desc' },
                                },
                            },
                            orderBy: { delivery_date: 'desc' },
                        },
                    },
                },
                fromFacility: true,
                toFacility: true,
            },
            orderBy: { date_referred: 'desc' }
        });

        return res.status(200).json({
            message: "Referrals list retrieved",
            data: referralList
        });

    } catch (error) {
        return next(error);
    }
};

const getPublicReferral = async (req, res, next) => {
    try {
        const { identifier } = req.params;
        const { pin } = req.query;

        if (!identifier) {
            return res.status(400).json({ error: "Referral identifier is required" });
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
        let referral = await prisma.online_Referral.findFirst({
            where: isUuid ? { referral_id: identifier } : {
                OR: [
                    { referral_id: identifier },
                    { secure_link: { endsWith: identifier } }
                ]
            },
            include: {
                pregnancy: {
                    include: {
                        mother: {
                            include: {
                                user: {
                                    select: {
                                        user_id: true,
                                        first_name: true,
                                        middle_name: true,
                                        last_name: true,
                                        phone_number: true,
                                        address: true,
                                        email: true,
                                        profile_url: true,
                                    }
                                }
                            }
                        },
                        prenatalVisits: {
                            orderBy: { visit_date: 'desc' },
                            include: {
                                healthWorker: {
                                    select: {
                                        first_name: true,
                                        last_name: true,
                                        role: true
                                    }
                                }
                            }
                        },
                        labScreenings: {
                            orderBy: { date_of_screening: 'desc' },
                        },
                        supplementationRecords: {
                            orderBy: { date_given: 'desc' },
                        },
                        cdssAlerts: {
                            orderBy: { updated_at: 'desc' },
                        },
                        deliveryOutcomes: {
                            include: {
                                newbornRecords: true,
                                postpartumVisits: {
                                    orderBy: { visit_date: 'desc' },
                                },
                            },
                            orderBy: { delivery_date: 'desc' },
                        },
                    }
                },
                fromFacility: true,
                toFacility: true,
            }
        });

        if (!referral) {
            return res.status(404).json({ error: "Referral record not found or link might have expired" });
        }

        const lockout = checkReferralLockout(referral.referral_id);

        if (lockout.isLocked) {
            return res.status(429).json({ error: `Too many wrong PIN attempts. Link locked for ${lockout.minutesLeft} more minute(s).` });
        }

        const isPinRequired = Boolean(referral.shared_pin);
        const providedPin = (pin || "").toString().trim();
        const isPinValid = !isPinRequired || (providedPin && providedPin === referral.shared_pin.toString().trim());

        if (isPinRequired && providedPin && !isPinValid) {
            const attempt = recordFailedReferralPin(referral.referral_id);
            if (attempt.count >= 5) {
                return res.status(429).json({ error: "Too many wrong PIN attempts. Link is locked for 15 minutes." });
            }
        } else if (isPinValid) {
            clearReferralPin(referral.referral_id);
        }

        const motherUser = referral.pregnancy?.mother?.user;
        const motherDetails = referral.pregnancy?.mother;
        const latestVisit = referral.pregnancy?.prenatalVisits?.[0];

        const publicData = {
            referral_id: referral.referral_id,
            status: referral.status,
            date_referred: referral.date_referred,
            reason: referral.reason,
            response_notes: referral.response_notes,
            outcome: referral.outcome,
            date_responded: referral.date_responded,
            version: referral.version,
            isPinRequired,
            isPinVerified: isPinValid,
            referring_facility: {
                facility_id: referral.fromFacility?.facility_id,
                name: referral.fromFacility?.facility_name || "Origin Clinic",
                address: referral.fromFacility?.address,
                contact: referral.fromFacility?.contact_number,
                email: referral.fromFacility?.email,
                type: referral.fromFacility?.type,
                profile_url: referral.fromFacility?.facility_profile_url,
            },
            destination_facility: referral.toFacility ? {
                facility_id: referral.toFacility.facility_id,
                name: referral.toFacility.facility_name,
                address: referral.toFacility.address,
                contact: referral.toFacility.contact_number,
                email: referral.toFacility.email,
            } : {
                name: referral.external_facility_name || "External Hospital / Clinic"
            },
        };

        if (isPinValid) {
            publicData.patient = {
                mother_id: motherDetails?.mother_id,
                name: motherUser ? `${motherUser.first_name || ""} ${motherUser.middle_name || ""} ${motherUser.last_name || ""}`.trim() : "Confidential Patient",
                first_name: motherUser?.first_name,
                middle_name: motherUser?.middle_name,
                last_name: motherUser?.last_name,
                age: motherDetails?.age,
                birth_date: motherDetails?.birth_date,
                blood_type: motherDetails?.blood_type,
                civil_status: motherDetails?.civil_status,
                phone: motherUser?.phone_number,
                address: motherUser?.address,
                email: motherUser?.email,
                profile_url: motherUser?.profile_url,
                family_serial_no: motherDetails?.family_serial_no,
            };
            publicData.obstetric_info = {
                pregnancy_id: referral.pregnancy?.pregnancy_id,
                gravida: referral.pregnancy?.gravida,
                parity: referral.pregnancy?.parity,
                lmp_date: referral.pregnancy?.lmp_date,
                age_group: referral.pregnancy?.age_group,
                bmi_category: referral.pregnancy?.bmi_category,
                pregnancy_status: referral.pregnancy?.pregnancy_status,
                co_morbidities: referral.pregnancy?.co_morbidities,
                previous_delivery_history: referral.pregnancy?.previous_delivery_history,
                deworming_given: referral.pregnancy?.deworming_given,
                deworming_date: referral.pregnancy?.deworming_date,
                latest_vitals: latestVisit ? {
                    visit_date: latestVisit.visit_date,
                    gestational_age_weeks: latestVisit.age_of_gestation_weeks,
                    bp: `${latestVisit.bp_systolic}/${latestVisit.bp_diastolic}`,
                    pulse_rate: latestVisit.pulse_rate_bpm,
                    temp: latestVisit.temperature_celsius,
                    fundic_height: latestVisit.fundic_height_cm,
                    fetal_heart_tone: latestVisit.fetal_heart_tone_bpm,
                    risk_level: latestVisit.risk_level_assessed,
                    danger_signs: latestVisit.danger_signs_observed,
                    chief_complaint: latestVisit.chief_complaint,
                } : null
            };
            publicData.prenatal_visits = referral.pregnancy?.prenatalVisits || [];
            publicData.lab_screenings = referral.pregnancy?.labScreenings || [];
            publicData.supplements = referral.pregnancy?.supplementationRecords || [];
            publicData.cdss_alerts = referral.pregnancy?.cdssAlerts || [];

            let deliveryOutcomes = referral.pregnancy?.deliveryOutcomes || [];
            const motherId = referral.pregnancy?.mother_id;
            const motherUserId = motherUser?.user_id;

            const secondaryTasks = [];

            if (deliveryOutcomes.length === 0 && motherId) {
                secondaryTasks.push(
                    prisma.delivery_Outcome.findMany({
                        where: {
                            pregnancy: {
                                OR: [
                                    { mother_id: motherId },
                                    ...(motherUserId ? [{ mother: { user_id: motherUserId } }] : [])
                                ]
                            }
                        },
                        include: {
                            newbornRecords: true,
                            postpartumVisits: {
                                orderBy: { visit_date: 'desc' }
                            }
                        },
                        orderBy: { delivery_date: 'desc' }
                    }).then((deliveries) => {
                        if (deliveries && deliveries.length > 0) deliveryOutcomes = deliveries;
                    }).catch(() => {})
                );
            }

            if (motherUserId) {
                secondaryTasks.push(
                    prisma.appointment.findMany({
                        where: { user_id: motherUserId },
                        orderBy: { appointment_date: 'desc' },
                        take: 5
                    }).then((appts) => {
                        publicData.appointments = appts || [];
                    }).catch(() => {
                        publicData.appointments = [];
                    })
                );
            } else {
                publicData.appointments = [];
            }

            secondaryTasks.push(
                prisma.online_Referral.findMany({
                    where: {
                        pregnancy_id: referral.pregnancy_id,
                        referral_id: { not: referral.referral_id }
                    },
                    select: {
                        referral_id: true,
                        date_referred: true,
                        status: true,
                        reason: true,
                        fromFacility: { select: { facility_name: true } },
                        toFacility: { select: { facility_name: true } },
                        external_facility_name: true,
                    },
                    orderBy: { date_referred: 'desc' },
                    take: 3
                }).then((prev) => {
                    publicData.previous_referrals = prev || [];
                }).catch(() => {
                    publicData.previous_referrals = [];
                })
            );

            await Promise.all(secondaryTasks);

            publicData.delivery_outcomes = deliveryOutcomes;
        }

        return res.status(200).json({
            message: "Public referral retrieved",
            data: publicData
        });

    } catch (error) {
        return next(error);
    }
};

const respondPublicReferral = async (req, res, next) => {
    try {
        const { identifier } = req.params;
        const { pin, status, response_notes, outcome } = req.body;

        if (!identifier || !status) {
            return res.status(400).json({ error: "Missing required fields, status is required" });
        }

        const validStatuses = [
            "pending",
            "acknowledged",
            "accepted",
            "in_progress",
            "in progress",
            "in_transit",
            "in transit",
            "admitted",
            "completed",
            "transferred",
            "rejected",
            "declined",
            "cancelled"
        ];

        const normalizedStatus = status.toLowerCase().replace(/\s+/g, '_');

        if (!validStatuses.includes(status.toLowerCase()) && !validStatuses.includes(normalizedStatus)) {
            return res.status(400).json({ error: `Invalid status option. Must be one of: ${validStatuses.join(", ")}` });
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
        let referral = await prisma.online_Referral.findFirst({
            where: isUuid ? { referral_id: identifier } : {
                OR: [
                    { referral_id: identifier },
                    { secure_link: { endsWith: identifier } }
                ]
            },
            include: {
                fromFacility: true,
                pregnancy: {
                    include: {
                        mother: {
                            include: { user: true }
                        }
                    }
                }
            }
        });

        if (!referral) {
            return res.status(404).json({ error: "Referral record not found" });
        }

        if (referral.shared_pin) {
            if (!pin || pin.toString().trim() !== referral.shared_pin.toString().trim()) {
                return res.status(403).json({ error: "Invalid security PIN, action unauthorized" });
            }
        }

        const standardStatus = normalizedStatus === "declined" ? "rejected" : normalizedStatus;

        let updatedResponseNotes = referral.response_notes;
        if (response_notes !== undefined && response_notes.trim()) {
            const timestamp = new Date().toLocaleString("en-US", { timeZone: "Asia/Manila" });
            const stageLabel = standardStatus.toUpperCase().replace(/_/g, ' ');
            const noteEntry = `[${timestamp}] [STAGE: ${stageLabel}]: ${response_notes.trim()}`;
            if (referral.response_notes && referral.response_notes.trim()) {
                if (!referral.response_notes.includes(response_notes.trim())) {
                    updatedResponseNotes = `${referral.response_notes}\n${noteEntry}`;
                }
            } else {
                updatedResponseNotes = noteEntry;
            }
        }

        const updated = await prisma.online_Referral.update({
            where: { referral_id: referral.referral_id },
            data: {
                status: standardStatus,
                ...(updatedResponseNotes !== undefined && { response_notes: updatedResponseNotes }),
                ...(outcome !== undefined && { outcome: outcome }),
                is_completed: standardStatus === "completed" || standardStatus === "admitted",
                date_responded: new Date(),
                version: { increment: 1 },
            }
        });

        if (['accepted', 'admitted'].includes(standardStatus) && referral.to_facility_id) {
            try {
                const [pregnancy, toFacility] = await Promise.all([
                    prisma.pregnancy.findUnique({
                        where: { pregnancy_id: referral.pregnancy_id },
                        select: {
                            mother_id: true,
                            mother: { select: { user_id: true } }
                        }
                    }),
                    prisma.facility.findUnique({
                        where: { facility_id: referral.to_facility_id },
                        select: { facility_name: true }
                    })
                ]);

                if (pregnancy?.mother_id) {
                    await prisma.$transaction(async (tx) => {
                        await tx.mother_Facility_Enrollment.upsert({
                            where: {
                                mother_id_facility_id: {
                                    mother_id: pregnancy.mother_id,
                                    facility_id: referral.to_facility_id
                                }
                            },
                            update: {
                                status: 'Active',
                                notes: `Automatically enrolled via accepted referral #${referral.referral_id}`
                            },
                            create: {
                                mother_id: pregnancy.mother_id,
                                facility_id: referral.to_facility_id,
                                status: 'Active',
                                notes: `Automatically enrolled via accepted referral #${referral.referral_id}`
                            }
                        });
                        await tx.mother_Facility_Enrollment.updateMany({
                            where: {
                                mother_id: pregnancy.mother_id,
                                facility_id: referral.from_facility_id,
                                status: 'Active'
                            },
                            data: {
                                status: 'Transferred',
                                notes: `Transferred to facility #${referral.to_facility_id} on ${new Date().toISOString()}`
                            }
                        });
                        await cancelOpenFacilityAppointmentsOnTransfer(tx, {
                            userId: pregnancy.mother?.user_id,
                            sourceFacilityId: referral.from_facility_id,
                            targetFacilityId: referral.to_facility_id,
                            targetFacilityName: toFacility?.facility_name || 'receiving facility',
                            reasonVerb: 'referred & admitted to',
                        });
                    });
                }
            } catch (enrollErr) {
                console.warn("[respondPublicReferral] Facility enrollment update notice:", enrollErr.message);
            }
        }

        try {
            const originStaff = await prisma.user.findMany({
                where: {
                    facility_id: referral.from_facility_id,
                    role: { in: ['Admin', 'Doctor', 'Midwife', 'Nurse', 'HealthcareStaff', 'FacilityAdmin', 'Worker'] }
                },
                select: { user_id: true }
            });

            if (originStaff.length > 0) {
                const patientName = referral.pregnancy?.mother?.user
                    ? `${referral.pregnancy.mother.user.first_name || ""} ${referral.pregnancy.mother.user.last_name || ""}`.trim()
                    : "Referred Patient";

                const preview = response_notes ? ` - Note: "${response_notes.trim().slice(0, 60)}..."` : "";
                const notifMsg = `Hospital Update for ${patientName}: Stage updated to ${standardStatus.toUpperCase().replace(/_/g, ' ')}${preview}`;

                await prisma.notification.createMany({
                    data: originStaff.map((staff) => ({
                        user_id: staff.user_id,
                        notification_type: 'Referral',
                        notification_message: notifMsg,
                        notification_date: new Date()
                    }))
                });
            }
        } catch (notifErr) {
            console.warn("[respondPublicReferral] Notification dispatch notice:", notifErr.message);
        }

        return res.status(200).json({
            message: `Referral status updated to ${standardStatus}`,
            data: updated
        });

    } catch (error) {
        return next(error);
    }
};

const clarifyPublicReferral = async (req, res, next) => {
    try {
        const { identifier } = req.params;
        const { pin, topic, priority, message, sender_name, sender_contact } = req.body;

        if (!identifier || !message || !message.trim()) {
            return res.status(400).json({ error: "Missing required fields: message is required" });
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
        let referral = await prisma.online_Referral.findFirst({
            where: isUuid ? { referral_id: identifier } : {
                OR: [
                    { referral_id: identifier },
                    { secure_link: { endsWith: identifier } }
                ]
            },
            include: {
                fromFacility: true,
                pregnancy: {
                    include: {
                        mother: {
                            include: { user: true }
                        }
                    }
                }
            }
        });

        if (!referral) {
            return res.status(404).json({ error: "Referral record not found" });
        }

        if (referral.shared_pin) {
            if (!pin || pin.toString().trim() !== referral.shared_pin.toString().trim()) {
                return res.status(403).json({ error: "Invalid security PIN, action unauthorized" });
            }
        }

        const patientName = referral.pregnancy?.mother?.user 
            ? `${referral.pregnancy.mother.user.first_name} ${referral.pregnancy.mother.user.last_name}`
            : "Referred Patient";

        const logTimestamp = new Date().toLocaleString("en-US", { timeZone: "Asia/Manila" });
        const senderInfo = sender_name ? ` (from ${sender_name}${sender_contact ? ' - ' + sender_contact : ''})` : "";
        const clarificationEntry = `\n[${logTimestamp}] INQUIRY [${(priority || 'urgent').toUpperCase()} - ${topic || 'General'}]${senderInfo}: ${message.trim()}`;
        
        const updatedResponseNotes = referral.response_notes 
            ? `${referral.response_notes}\n${clarificationEntry}`
            : clarificationEntry;

        const updated = await prisma.online_Referral.update({
            where: { referral_id: referral.referral_id },
            data: {
                response_notes: updatedResponseNotes,
                updated_at: new Date()
            }
        });

        try {
            const originStaff = await prisma.user.findMany({
                where: {
                    facility_id: referral.from_facility_id,
                    role: { in: ['Admin', 'Doctor', 'Midwife', 'Nurse', 'HealthcareStaff', 'FacilityAdmin', 'Worker'] }
                },
                select: { user_id: true }
            });

            if (originStaff.length > 0) {
                const inquiryMsg = `Hospital Inquiry [${(priority || 'urgent').toUpperCase()}]: ${topic ? topic + ' - ' : ''}${message.trim()}`;

                await prisma.notification.createMany({
                    data: originStaff.map((staff) => ({
                        user_id: staff.user_id,
                        notification_type: 'Referral',
                        notification_message: inquiryMsg,
                        notification_date: new Date()
                    }))
                });
            }
        } catch (notifErr) {
            console.warn("[clarifyPublicReferral] Notification dispatch notice:", notifErr.message);
        }

        return res.status(200).json({
            message: "Clinical inquiry recorded and dispatched to referring facility.",
            data: updated
        });

    } catch (error) {
        return next(error);
    }
};

module.exports = {
    generatePin,
    createSecuredLink,
    createReferral,
    getAllReferrals,
    getReferralById,
    updateReferral,
    respondToReferral,
    deleteReferral,
    getReferralByFacility,
    getAllReferralByPregnancy,
    getPublicReferral,
    respondPublicReferral,
    clarifyPublicReferral,
};
