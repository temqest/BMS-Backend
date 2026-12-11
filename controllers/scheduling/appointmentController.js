const prisma = require('../../util/db');
const validate = require('../../util/validation');
const { updateWithMVCC } = require('../../services/conflicResolution');
const { resolveEntityId } = require('../../middleware/idResolver');
const sendPush = require('../../services/pushNotificationService');

const APP_TIMEZONE = 'Asia/Manila';
const DEFAULT_DAILY_WARNING_LIMIT = 10;
const INACTIVE_APPOINTMENT_STATUSES = ['cancelled', 'canceled', 'rejected'];

const normalizeTimeSlot = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return { key: '', label: '09:00 AM' };

    const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
        let hours = Number.parseInt(ampmMatch[1], 10);
        const minutes = Number.parseInt(ampmMatch[2], 10);
        const period = ampmMatch[3].toUpperCase();
        if (period === 'PM' && hours < 12) hours += 12;
        if (period === 'AM' && hours === 12) hours = 0;
        const key = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
        const h12 = hours % 12 || 12;
        return { key, label: `${String(h12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}` };
    }

    const twentyFourMatch = raw.match(/^(\d{1,2}):(\d{2})/);
    if (twentyFourMatch) {
        const hours = Number.parseInt(twentyFourMatch[1], 10);
        const minutes = Number.parseInt(twentyFourMatch[2], 10);
        if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
            const key = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
            const period = hours < 12 ? 'AM' : 'PM';
            const h12 = hours % 12 || 12;
            return { key, label: `${String(h12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}` };
        }
    }

    return { key: raw.toLowerCase(), label: raw };
};

const getDayUtcBounds = (dateKey) => {
    const [year, month, day] = dateKey.split('-').map(Number);
    return {
        dayStart: new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0)),
        dayEnd: new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999)),
    };
};

const isActiveAppointmentStatus = (status) => {
    const normalized = String(status || 'scheduled').trim().toLowerCase();
    return !INACTIVE_APPOINTMENT_STATUSES.includes(normalized);
};

const enrichAppointmentsWithQueue = async (appointments) => {
    if (!Array.isArray(appointments) || appointments.length === 0) return appointments;

    const bucketMap = new Map();
    for (const appt of appointments) {
        const dateKey = extractCalendarDateKey(appt.appointment_date);
        const facilityId = appt.facility_id || appt.facility?.facility_id || null;
        if (!dateKey || !facilityId) continue;
        const bucketKey = `${facilityId}::${dateKey}`;
        if (!bucketMap.has(bucketKey)) {
            bucketMap.set(bucketKey, { facilityId, dateKey });
        }
    }

    if (bucketMap.size === 0) return appointments;

    const facilityIds = Array.from(new Set(Array.from(bucketMap.values()).map((b) => b.facilityId)));
    const dateKeys = Array.from(new Set(Array.from(bucketMap.values()).map((b) => b.dateKey))).sort();
    const minBounds = getDayUtcBounds(dateKeys[0]);
    const maxBounds = getDayUtcBounds(dateKeys[dateKeys.length - 1]);

    const [siblings, facilities] = await Promise.all([
        prisma.appointment.findMany({
            where: {
                facility_id: { in: facilityIds },
                appointment_date: {
                    gte: minBounds.dayStart,
                    lte: maxBounds.dayEnd,
                },
            },
            select: {
                appointment_id: true,
                facility_id: true,
                appointment_date: true,
                appointment_time: true,
                status: true,
                queue_number: true,
                created_at: true,
            },
            orderBy: [
                { created_at: 'asc' },
                { appointment_id: 'asc' },
            ],
        }),
        prisma.facility.findMany({
            where: { facility_id: { in: facilityIds } },
            select: { facility_id: true, daily_appointment_warning_limit: true },
        }),
    ]);

    const warningLimitByFacility = new Map(
        facilities.map((f) => [f.facility_id, f.daily_appointment_warning_limit ?? DEFAULT_DAILY_WARNING_LIMIT])
    );

    const groupedByDay = new Map();
    for (const item of siblings) {
        if (!isActiveAppointmentStatus(item.status)) continue;
        const dKey = extractCalendarDateKey(item.appointment_date);
        if (!dKey || !item.facility_id) continue;
        const key = `${item.facility_id}::${dKey}`;
        if (!groupedByDay.has(key)) groupedByDay.set(key, []);
        groupedByDay.get(key).push(item);
    }

    const queueMetaById = new Map();
    for (const [key, dayList] of groupedByDay.entries()) {
        const facilityId = key.split('::')[0];
        const warningLimit = warningLimitByFacility.get(facilityId) ?? DEFAULT_DAILY_WARNING_LIMIT;
        const slotBuckets = new Map();

        dayList.forEach((item, idx) => {
            const slotKey = normalizeTimeSlot(item.appointment_time).key;
            if (!slotBuckets.has(slotKey)) slotBuckets.set(slotKey, []);
            slotBuckets.get(slotKey).push(item.appointment_id);
            queueMetaById.set(item.appointment_id, {
                queue_number: item.queue_number || idx + 1,
                daily_total: dayList.length,
                daily_warning_limit: warningLimit,
                slot_queue_number: slotBuckets.get(slotKey).length,
                slot_total: 0,
            });
        });

        for (const [, slotIds] of slotBuckets.entries()) {
            const totalInSlot = slotIds.length;
            slotIds.forEach((id) => {
                const existing = queueMetaById.get(id);
                if (existing) existing.slot_total = totalInSlot;
            });
        }
    }

    return appointments.map((appt) => {
        const meta = queueMetaById.get(appt.appointment_id);
        if (!meta) return appt;
        return {
            ...appt,
            queue_number: meta.queue_number,
            slot_queue_number: meta.slot_queue_number,
            slot_total: meta.slot_total,
            daily_total: meta.daily_total,
            daily_warning_limit: meta.daily_warning_limit,
        };
    });
};

const formatDateKeyInTimeZone = (date, timeZone = APP_TIMEZONE) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    return `${year}-${month}-${day}`;
};

const extractCalendarDateKey = (value) => {
    if (!value) return null;

    if (typeof value === 'string') {
        const trimmed = value.trim();
        const datePrefixMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (datePrefixMatch) {
            const year = Number(datePrefixMatch[1]);
            const month = Number(datePrefixMatch[2]);
            const day = Number(datePrefixMatch[3]);
            const check = new Date(Date.UTC(year, month - 1, day));
            if (
                check.getUTCFullYear() === year &&
                check.getUTCMonth() === month - 1 &&
                check.getUTCDate() === day
            ) {
                return `${datePrefixMatch[1]}-${datePrefixMatch[2]}-${datePrefixMatch[3]}`;
            }
            return null;
        }
    }

    const parsed = value instanceof Date ? value : new Date(value);
    if (isNaN(parsed.getTime())) return null;

    return formatDateKeyInTimeZone(parsed, 'UTC');
};

const isPastCalendarDate = (value) => {
    const targetKey = extractCalendarDateKey(value);
    if (!targetKey) return false;
    const todayKey = formatDateKeyInTimeZone(new Date(), APP_TIMEZONE);
    return targetKey < todayKey;
};

const sortAppointments = (appointments) => {
    if (!Array.isArray(appointments)) return appointments;

    return [...appointments].sort((a, b) => {
        const getPriority = (status) => {
            const s = (status || '').toLowerCase().trim();
            if (s === 'confirmed' || s === 'scheduled' || s === 'active' || s === 'pending') {
                return 1;
            }
            if (s === 'completed') {
                return 2;
            }
            if (s === 'cancelled' || s === 'canceled' || s === 'missed' || s === 'rejected') {
                return 3;
            }
            return 1;
        };

        const priorityA = getPriority(a.status);
        const priorityB = getPriority(b.status);

        if (priorityA !== priorityB) {
            return priorityA - priorityB;
        }

        const dateA = a.appointment_date ? new Date(a.appointment_date).getTime() : 0;
        const dateB = b.appointment_date ? new Date(b.appointment_date).getTime() : 0;

        if (dateA !== dateB) {
            return dateA - dateB;
        }

        const timeA = (a.appointment_time || '').toString();
        const timeB = (b.appointment_time || '').toString();
        return timeA.localeCompare(timeB);
    });
};

const createAppointment = async (req, res, next) => {
    try {
        const {
            user_id,
            mother_id,
            facility_id,
            appointment_date,
            appointment_time,
            appointment_type,
            reason,
        } = req.body;

        const appointmentDateKey = extractCalendarDateKey(appointment_date);
        if (!appointmentDateKey) {
            return res.status(400).json({ error: "A valid appointment date is required." });
        }

        if (isPastCalendarDate(appointmentDateKey)) {
            return res.status(400).json({ error: "Appointment date cannot be in the past. Please select today or a future date." });
        }

        const lookupId = user_id || mother_id;
        let userRecord = null;
        let targetUserId = null;

        if (lookupId && !lookupId.startsWith("temp-")) {
            userRecord = await prisma.user.findFirst({
                where: {
                    OR: [
                        { user_id: lookupId },
                        { mother: { mother_id: lookupId } }
                    ]
                }
            });
            targetUserId = userRecord?.user_id;
        }

        if (!userRecord && lookupId) {
            userRecord = await prisma.user.findFirst({
                where: {
                    OR: [
                        { user_id: lookupId },
                        { mother: { mother_id: lookupId } }
                    ]
                }
            });
            targetUserId = userRecord?.user_id;
        }

        if (!userRecord && (req.body.phone_number || (req.body.first_name && req.body.last_name))) {
            userRecord = await prisma.user.findFirst({
                where: {
                    role: "Mother",
                    OR: [
                        req.body.phone_number ? { phone_number: req.body.phone_number.trim() } : undefined,
                        (req.body.first_name && req.body.last_name) ? {
                            first_name: req.body.first_name.trim(),
                            last_name: req.body.last_name.trim()
                        } : undefined
                    ].filter(Boolean)
                }
            });
            targetUserId = userRecord?.user_id;
        }

        if (!userRecord) {
            return res.status(404).json({ error: "Patient user record not found. Please ensure the mother is registered." });
        }

        const [facilityRecord, isConflict] = await Promise.all([
            facility_id ? prisma.facility.findUnique({ where: { facility_id } }) : Promise.resolve(true),
            prisma.appointment.findFirst({
                where: {
                    user_id: targetUserId,
                    appointment_date: new Date(appointment_date),
                    appointment_time: appointment_time,
                }
            })
        ]);

        if (facility_id && !facilityRecord) {
            return res.status(404).json({ error: "Facility not found" });
        }

        const targetFacilityId = req.user?.role === 'SystemAdmin'
            ? (facility_id || null)
            : (req.user?.facility_id || facility_id || null);

        const resolvedFacility = targetFacilityId
            ? (facilityRecord && facilityRecord.facility_id === targetFacilityId
                ? facilityRecord
                : await prisma.facility.findUnique({ where: { facility_id: targetFacilityId } }))
            : null;
        const dailyWarningLimit = resolvedFacility?.daily_appointment_warning_limit ?? DEFAULT_DAILY_WARNING_LIMIT;
        const { dayStart, dayEnd } = getDayUtcBounds(appointmentDateKey);

        if (targetFacilityId && !isNaN(dayStart.getTime())) {
            const closedSchedule = await prisma.facility_Schedule.findFirst({
                where: {
                    facility_id: targetFacilityId,
                    available_date: {
                        gte: dayStart,
                        lte: dayEnd,
                    },
                    is_available: false,
                }
            });

            if (closedSchedule) {
                return res.status(400).json({
                    error: "Facility is closed or has an exemption on this date. Appointments cannot be scheduled."
                });
            }
        }

        if (isConflict) {
            const [enrichedConflict] = await enrichAppointmentsWithQueue([isConflict]);
            return res.status(200).json({
                message: "Appointment already scheduled for this user at this date/time",
                data: enrichedConflict,
            });
        }

        let previousDailyCount = 0;
        let previousSlotCount = 0;
        const normalizedTargetSlot = normalizeTimeSlot(appointment_time);

        if (targetFacilityId && !isNaN(dayStart.getTime())) {
            const sameDayAppointments = await prisma.appointment.findMany({
                where: {
                    facility_id: targetFacilityId,
                    appointment_date: {
                        gte: dayStart,
                        lte: dayEnd,
                    },
                },
                select: {
                    appointment_id: true,
                    appointment_time: true,
                    status: true,
                },
            });
            const activeSameDay = sameDayAppointments.filter((item) => isActiveAppointmentStatus(item.status));
            previousDailyCount = activeSameDay.length;
            previousSlotCount = activeSameDay.filter(
                (item) => normalizeTimeSlot(item.appointment_time).key === normalizedTargetSlot.key
            ).length;
        }

        const queueNumber = previousDailyCount + 1;
        const slotQueueNumber = previousSlotCount + 1;

        const newAppointment = await prisma.appointment.create({
            data: {
                user_id: targetUserId,
                facility_id: targetFacilityId,
                appointment_date: new Date(appointment_date),
                appointment_time: appointment_time,
                appointment_type: appointment_type ? appointment_type : "Prenatal Visit",
                reason: reason ? reason : null,
                status: "scheduled",
                queue_number: queueNumber,
                sync_status: "synced",
            },
            include: {
                user: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        phone_number: true,
                        email: true,
                    },
                },
                facility: true,
            },
        });

        try {
            const readableDate = new Date(`${appointmentDateKey}T00:00:00`).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
            });
            const readableTime = normalizedTargetSlot.label || appointment_time;
            const facilityLabel = newAppointment.facility?.facility_name ? ` at ${newAppointment.facility.facility_name}` : '';
            const queueMessage = `Your ${newAppointment.appointment_type}${facilityLabel} on ${readableDate} at ${readableTime} is confirmed. You are Queue #${slotQueueNumber} for the ${readableTime} time slot (Queue #${queueNumber} for the day).`;

            const queueNotification = await prisma.notification.create({
                data: {
                    user_id: targetUserId,
                    notification_type: 'appointment_queue',
                    notification_message: queueMessage,
                    is_read: false,
                    sync_status: 'synced',
                },
            });

            if (req.socketService?.emitToUser) {
                req.socketService.emitToUser(targetUserId, 'notification:new', {
                    ...queueNotification,
                    category: 'appointment',
                    queue_number: queueNumber,
                    slot_queue_number: slotQueueNumber,
                    appointment_id: newAppointment.appointment_id,
                });
            }

            sendPush.sendNotificationToUser(targetUserId, `Appointment Queue #${slotQueueNumber} (${readableTime})`, queueMessage, {
                appointment_id: newAppointment.appointment_id,
                queue_number: String(queueNumber),
                slot_queue_number: String(slotQueueNumber),
                type: 'appointment_queue',
            }).catch(() => {});
        } catch {}

        return res.status(201).json({
            message: "Appointment successfully scheduled",
            data: {
                ...newAppointment,
                queue_number: queueNumber,
                slot_queue_number: slotQueueNumber,
                slot_total: slotQueueNumber,
                daily_total: queueNumber,
                daily_warning_limit: dailyWarningLimit,
            },
            queue_meta: {
                daily_count: queueNumber,
                previous_daily_count: previousDailyCount,
                warning_limit: dailyWarningLimit,
                warning_exceeded: previousDailyCount >= dailyWarningLimit,
                queue_number: queueNumber,
                slot_queue_number: slotQueueNumber,
                slot_total: slotQueueNumber,
            },
        });

    } catch (error) {
        return next(error);
    }
};

const getAllAppointments = async (req, res, next) => {
    try {
        const isSuper = req.user?.role === 'SystemAdmin' || req.user?.role === 'SuperAdmin';
        const isAdmin = req.user?.role === 'Admin';
        const currentUserId = req.user?.user_id;
        const requestedScope = req.query.scope;

        let whereClause = {};

        if (req.user?.role === 'Mother') {
            whereClause = { user_id: req.user?.user_id };
        } else if (requestedScope === 'user' || (!isSuper && !isAdmin && requestedScope !== 'facility')) {
            const staffFacilityId = req.user?.facility_id;
            const facilityCondition = staffFacilityId ? {
                OR: [
                    { facility_id: staffFacilityId },
                    { AND: [{ facility_id: null }, { user: { facility_id: staffFacilityId } }] }
                ]
            } : {};

            whereClause = {
                AND: [
                    facilityCondition,
                    {
                        OR: [
                            { user_id: currentUserId },
                            {
                                user: {
                                    mother: {
                                        OR: [
                                            { assigned_worker_id: currentUserId },
                                            { created_by_id: currentUserId }
                                        ]
                                    }
                                }
                            }
                        ]
                    }
                ]
            };
        } else if (isSuper) {
            whereClause = req.query.facility_id ? { facility_id: req.query.facility_id } : {};
        } else {
            const staffFacilityId = req.user?.facility_id;
            whereClause = {
                OR: [
                    { facility_id: staffFacilityId },
                    { AND: [{ facility_id: null }, { user: { facility_id: staffFacilityId } }] }
                ]
            };
        }

        const appointments = await prisma.appointment.findMany({
            where: whereClause,
            include: {
                user: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        phone_number: true,
                        email: true,
                    },
                },
                facility: true,
            },
            orderBy: { appointment_date: 'asc' },
        });

        const sortedAppointments = sortAppointments(appointments);
        const enrichedAppointments = await enrichAppointmentsWithQueue(sortedAppointments);

        return res.status(200).json({
            message: "Appointments retrieved successfully",
            data: enrichedAppointments,
        });

    } catch (error) {
        return next(error);
    }
};

const getAppointmentById = async (req, res, next) => {
    try {
        const { appointment_id } = req.params;

        if (!appointment_id) {
            return res.status(400).json({ error: "Appointment ID is required" });
        }

        const appointment = await prisma.appointment.findUnique({
            where: { appointment_id: appointment_id },
            include: {
                user: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        phone_number: true,
                        email: true,
                    },
                },
                facility: true,
            },
        });

        if (!appointment) {
            return res.status(404).json({ error: "Appointment not found" });
        }

        if (req.user?.role === 'Mother' && appointment.user_id !== req.user?.user_id) {
            return res.status(403).json({ error: "You cannot view another patient's appointment." });
        }

        if (req.user?.role !== 'SystemAdmin' && req.user?.role !== 'Mother' && appointment.facility_id && appointment.facility_id !== req.user?.facility_id) {
            return res.status(403).json({ error: "You cannot access appointments for another facility." });
        }

        const [enrichedAppointment] = await enrichAppointmentsWithQueue([appointment]);

        return res.status(200).json({
            message: "Appointment details retrieved successfully",
            data: enrichedAppointment,
        });

    } catch (error) {
        return next(error);
    }
};

const getAppointmentsByUser = async (req, res, next) => {
    try {
        const { user_id } = req.params;

        if (!user_id) {
            return res.status(400).json({ error: "User ID is required" });
        }

        if (req.user?.role === 'Mother' && user_id !== req.user?.user_id) {
            return res.status(403).json({ error: "You can only view your own appointments." });
        }

        if (!(await validate.isUserExist(user_id))) {
            return res.status(404).json({ error: "User not found" });
        }

        const appointments = await prisma.appointment.findMany({
            where: { user_id: user_id },
            include: {
                facility: true,
            },
            orderBy: { appointment_date: 'asc' },
        });

        const sortedAppointments = sortAppointments(appointments);
        const enrichedAppointments = await enrichAppointmentsWithQueue(sortedAppointments);

        return res.status(200).json({
            message: "User appointments retrieved successfully",
            data: enrichedAppointments,
        });

    } catch (error) {
        return next(error);
    }
};

const getAppointmentsByFacility = async (req, res, next) => {
    try {
        const { facility_id } = req.params;

        if (!facility_id) {
            return res.status(400).json({ error: "Facility ID is required" });
        }

        if (req.user?.role !== 'SystemAdmin' && facility_id !== req.user?.facility_id) {
            return res.status(403).json({ error: "You cannot view appointments for another facility." });
        }

        if (!(await validate.isFacilityExist(facility_id))) {
            return res.status(404).json({ error: "Facility not found" });
        }

        const appointments = await prisma.appointment.findMany({
            where: {
                OR: [
                    { facility_id: facility_id },
                    { AND: [{ facility_id: null }, { user: { facility_id: facility_id } }] }
                ]
            },
            include: {
                user: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        phone_number: true,
                    },
                },
            },
            orderBy: { appointment_date: 'asc' },
        });

        const sortedAppointments = sortAppointments(appointments);
        const enrichedAppointments = await enrichAppointmentsWithQueue(sortedAppointments);

        return res.status(200).json({
            message: "Facility appointments retrieved successfully",
            data: enrichedAppointments,
        });

    } catch (error) {
        return next(error);
    }
};

const updateAppointment = async (req, res, next) => {
    try {
        let { appointment_id } = req.params;

        if (!appointment_id) {
            return res.status(400).json({ error: "Appointment ID is required" });
        }

        const { resolvedId, record } = await resolveEntityId('appointment', appointment_id, req.body);

        if (!resolvedId || !record) {
            return res.status(404).json({ error: "Appointment not found" });
        }

        appointment_id = resolvedId;

        const { strategy, version, ...clientData } = req.body;
        if (clientData.appointment_date !== undefined && clientData.appointment_date !== null) {
            const newDateKey = extractCalendarDateKey(clientData.appointment_date);
            if (!newDateKey) {
                return res.status(400).json({ error: "A valid appointment date is required." });
            }

            const existingDateKey = extractCalendarDateKey(record.appointment_date);
            if (newDateKey !== existingDateKey && isPastCalendarDate(newDateKey)) {
                return res.status(400).json({ error: "Appointment date cannot be rescheduled to a past date. Please select today or a future date." });
            }

            clientData.appointment_date = new Date(clientData.appointment_date);
        }

        const mvccResult = await updateWithMVCC('appointment', appointment_id, { version, ...clientData }, {
            strategy,
            userId: req.user?.user_id || req.user?.id
        });

        if (!mvccResult.resolved) {
            return res.status(409).json({
                error: "Conflict detected requiring manual review",
                details: mvccResult
            });
        }

        return res.status(200).json({
            message: "Appointment updated successfully",
            data: mvccResult.record,
            strategyUsed: mvccResult.strategyUsed
        });

    } catch (error) {
        return next(error);
    }
};

const cancelAppointment = async (req, res, next) => {
    try {
        let { appointment_id } = req.params;
        const { strategy, version } = req.body || {};

        if (!appointment_id) {
            return res.status(400).json({ error: "Appointment ID is required" });
        }

        const { resolvedId, record } = await resolveEntityId('appointment', appointment_id, req.body || {});

        if (!resolvedId || !record) {
            return res.status(404).json({ error: "Appointment not found" });
        }

        appointment_id = resolvedId;

        if (req.user?.role === 'Mother' && record.user_id !== req.user?.user_id) {
            return res.status(403).json({ error: "You can only cancel your own appointments." });
        }

        if (req.user?.role !== 'SystemAdmin' && req.user?.role !== 'Mother' && record.facility_id && record.facility_id !== req.user?.facility_id) {
            return res.status(403).json({ error: "You cannot cancel appointments for another facility." });
        }

        if (record.status && record.status.toLowerCase() === "completed") {
            return res.status(400).json({ error: "Completed appointments cannot be cancelled." });
        }

        const mvccResult = await updateWithMVCC('appointment', appointment_id, {
            version,
            status: "cancelled"
        }, {
            strategy,
            userId: req.user?.user_id || req.user?.id
        });

        if (!mvccResult.resolved) {
            return res.status(409).json({
                error: "Conflict detected requiring manual review",
                details: mvccResult
            });
        }

        return res.status(200).json({
            message: "Appointment cancelled successfully",
            data: mvccResult.record,
            strategyUsed: mvccResult.strategyUsed
        });

    } catch (error) {
        return next(error);
    }
};

const deleteAppointment = async (req, res, next) => {
    try {
        let { appointment_id } = req.params;

        if (!appointment_id) {
            return res.status(400).json({ error: "Appointment ID is required" });
        }

        const { resolvedId, record } = await resolveEntityId('appointment', appointment_id, req.query || req.body);

        if (!resolvedId || !record) {
            return res.status(200).json({ message: "Appointment already deleted" });
        }

        if (req.user?.role === 'Mother') {
            return res.status(403).json({ error: "Only clinical staff can delete appointment records." });
        }

        if (req.user?.role !== 'SystemAdmin' && record.facility_id && record.facility_id !== req.user?.facility_id) {
            return res.status(403).json({ error: "You cannot delete appointments for another facility." });
        }

        await prisma.appointment.delete({
            where: { appointment_id: appointment_id },
        });

        return res.status(200).json({
            message: "Appointment deleted successfully",
        });

    } catch (error) {
        return next(error);
    }
};

const getDailyAppointmentStatus = async (req, res, next) => {
    try {
        const requestedFacilityId = req.query.facility_id || req.params.facility_id || req.user?.facility_id;
        const dateParam = req.query.date || req.params.date;
        const timeParam = req.query.time || '';

        const dateKey = extractCalendarDateKey(dateParam);
        if (!dateKey) {
            return res.status(400).json({ error: "A valid date (YYYY-MM-DD) is required." });
        }

        if (!requestedFacilityId) {
            return res.status(400).json({ error: "Facility ID is required." });
        }

        const { dayStart, dayEnd } = getDayUtcBounds(dateKey);

        const [facility, sameDayAppointments] = await Promise.all([
            prisma.facility.findUnique({
                where: { facility_id: requestedFacilityId },
                select: {
                    facility_id: true,
                    facility_name: true,
                    daily_appointment_warning_limit: true,
                },
            }),
            prisma.appointment.findMany({
                where: {
                    facility_id: requestedFacilityId,
                    appointment_date: {
                        gte: dayStart,
                        lte: dayEnd,
                    },
                },
                select: {
                    appointment_id: true,
                    appointment_time: true,
                    status: true,
                },
            }),
        ]);

        const warningLimit = facility?.daily_appointment_warning_limit ?? DEFAULT_DAILY_WARNING_LIMIT;
        const activeAppointments = sameDayAppointments.filter((item) => isActiveAppointmentStatus(item.status));
        const totalScheduledToday = activeAppointments.length;
        const normalizedSlot = timeParam ? normalizeTimeSlot(timeParam) : null;
        const timeSlotCount = normalizedSlot
            ? activeAppointments.filter((item) => normalizeTimeSlot(item.appointment_time).key === normalizedSlot.key).length
            : 0;

        return res.status(200).json({
            facility_id: requestedFacilityId,
            facility_name: facility?.facility_name || null,
            date: dateKey,
            total_scheduled_today: totalScheduledToday,
            warning_limit: warningLimit,
            is_warning_reached: totalScheduledToday >= warningLimit,
            next_queue_number: totalScheduledToday + 1,
            time_slot: normalizedSlot ? normalizedSlot.label : null,
            time_slot_count: timeSlotCount,
            next_slot_queue_number: normalizedSlot ? timeSlotCount + 1 : null,
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    createAppointment,
    getAllAppointments,
    getAppointmentById,
    getAppointmentsByUser,
    getAppointmentsByFacility,
    getDailyAppointmentStatus,
    updateAppointment,
    cancelAppointment,
    deleteAppointment,
};
