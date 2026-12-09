const prisma = require('../../util/db');
const validate = require('../../util/validation');
const { updateWithMVCC } = require('../../services/conflicResolution');
const { resolveEntityId } = require('../../middleware/idResolver');

const APP_TIMEZONE = 'Asia/Manila';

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

        if (targetFacilityId && appointment_date) {
            const raw = typeof appointment_date === 'string' ? appointment_date.trim() : appointment_date;
            let year, month, day;
            if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw)) {
                const parts = raw.slice(0, 10).split('-').map(Number);
                year = parts[0];
                month = parts[1] - 1;
                day = parts[2];
            } else {
                const d = new Date(raw);
                year = d.getFullYear();
                month = d.getMonth();
                day = d.getDate();
            }
            const dayStart = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
            const dayEnd = new Date(Date.UTC(year, month, day, 23, 59, 59, 999));

            if (!isNaN(dayStart.getTime())) {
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
        }

        if (isConflict) {
            return res.status(200).json({
                message: "Appointment already scheduled for this user at this date/time",
                data: isConflict,
            });
        }

        const newAppointment = await prisma.appointment.create({
            data: {
                user_id: targetUserId,
                facility_id: targetFacilityId,
                appointment_date: new Date(appointment_date),
                appointment_time: appointment_time,
                appointment_type: appointment_type ? appointment_type : "Prenatal Visit",
                reason: reason ? reason : null,
                status: "scheduled",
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

        return res.status(201).json({
            message: "Appointment successfully scheduled",
            data: newAppointment,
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

        return res.status(200).json({
            message: "Appointments retrieved successfully",
            data: sortedAppointments,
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

        return res.status(200).json({
            message: "Appointment details retrieved successfully",
            data: appointment,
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

        return res.status(200).json({
            message: "User appointments retrieved successfully",
            data: sortedAppointments,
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

        return res.status(200).json({
            message: "Facility appointments retrieved successfully",
            data: sortedAppointments,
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

module.exports = {
    createAppointment,
    getAllAppointments,
    getAppointmentById,
    getAppointmentsByUser,
    getAppointmentsByFacility,
    updateAppointment,
    cancelAppointment,
    deleteAppointment,
};
