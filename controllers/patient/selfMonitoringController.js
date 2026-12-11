const prisma = require('../../util/db');
const sendPush = require('../../services/pushNotificationService');

const normalizePeriod = (value) => {
    const raw = String(value || '').trim().toLowerCase();
    if (raw === 'morning' || raw === 'am') return 'morning';
    if (raw === 'evening' || raw === 'pm' || raw === 'night') return 'evening';
    return null;
};

const parseOptionalInt = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number.parseInt(String(value), 10);
    return Number.isNaN(parsed) ? NaN : parsed;
};

const parseOptionalFloat = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number.parseFloat(String(value));
    return Number.isNaN(parsed) ? NaN : parsed;
};

const resolveMotherForUser = async (userId) => {
    if (!userId) return null;
    return prisma.mother.findFirst({
        where: {
            OR: [
                { user_id: userId },
                { mother_id: userId },
            ],
        },
        include: {
            user: {
                select: {
                    user_id: true,
                    first_name: true,
                    middle_name: true,
                    last_name: true,
                    facility_id: true,
                },
            },
            facilityEnrollments: {
                where: { status: 'Active' },
                select: { facility_id: true },
            },
            pregnancies: {
                orderBy: { date_of_registration: 'desc' },
                take: 1,
                select: { pregnancy_id: true, pregnancy_status: true },
            },
        },
    });
};

const hasStaffAccessToMother = (reqUser, motherRecord) => {
    if (!reqUser || !motherRecord) return false;
    const role = reqUser.role;
    if (role === 'SystemAdmin' || role === 'SuperAdmin') return true;
    if (role === 'Mother') return motherRecord.user_id === reqUser.user_id;

    const staffFacilityId = reqUser.facility_id;
    if (!staffFacilityId) return false;

    const matchesPrimary = motherRecord.user?.facility_id === staffFacilityId;
    const matchesEnrollment = (motherRecord.facilityEnrollments || []).some(
        (enrollment) => enrollment.facility_id === staffFacilityId
    );
    return matchesPrimary || matchesEnrollment;
};

const createSelfMonitoringLog = async (req, res, next) => {
    try {
        const {
            mother_id,
            pregnancy_id,
            recorded_date,
            period,
            bp_systolic,
            bp_diastolic,
            pulse_rate_bpm,
            weight_kg,
            temperature_celsius,
            fetal_movement_count,
            symptoms,
            notes,
        } = req.body || {};

        const normalizedPeriod = normalizePeriod(period);
        if (!normalizedPeriod) {
            return res.status(400).json({ error: 'Period must be either "morning" or "evening".' });
        }

        const systolic = parseOptionalInt(bp_systolic);
        const diastolic = parseOptionalInt(bp_diastolic);
        if (systolic === null || Number.isNaN(systolic) || systolic < 50 || systolic > 260) {
            return res.status(400).json({ error: 'Systolic blood pressure must be between 50 and 260 mmHg.' });
        }
        if (diastolic === null || Number.isNaN(diastolic) || diastolic < 30 || diastolic > 180) {
            return res.status(400).json({ error: 'Diastolic blood pressure must be between 30 and 180 mmHg.' });
        }
        if (systolic <= diastolic) {
            return res.status(400).json({ error: 'Systolic blood pressure must be greater than diastolic blood pressure.' });
        }

        const pulse = parseOptionalInt(pulse_rate_bpm);
        if (Number.isNaN(pulse) || (pulse !== null && (pulse < 30 || pulse > 220))) {
            return res.status(400).json({ error: 'Pulse rate must be between 30 and 220 bpm.' });
        }

        const weight = parseOptionalFloat(weight_kg);
        if (Number.isNaN(weight) || (weight !== null && (weight < 20 || weight > 250))) {
            return res.status(400).json({ error: 'Weight must be between 20 and 250 kg.' });
        }

        const temperature = parseOptionalFloat(temperature_celsius);
        if (Number.isNaN(temperature) || (temperature !== null && (temperature < 34 || temperature > 43))) {
            return res.status(400).json({ error: 'Temperature must be between 34 and 43 °C.' });
        }

        const kicks = parseOptionalInt(fetal_movement_count);
        if (Number.isNaN(kicks) || (kicks !== null && (kicks < 0 || kicks > 200))) {
            return res.status(400).json({ error: 'Fetal movement count must be between 0 and 200.' });
        }

        let targetMother = null;
        if (req.user?.role === 'Mother') {
            targetMother = await resolveMotherForUser(req.user.user_id);
        } else if (mother_id) {
            targetMother = await resolveMotherForUser(mother_id);
        }

        if (!targetMother) {
            return res.status(404).json({ error: 'Mother profile not found.' });
        }

        const parsedDate = recorded_date ? new Date(recorded_date) : new Date();
        if (Number.isNaN(parsedDate.getTime())) {
            return res.status(400).json({ error: 'Invalid recorded date.' });
        }

        const resolvedPregnancyId = pregnancy_id || targetMother.pregnancies?.[0]?.pregnancy_id || null;

        const created = await prisma.mother_Self_Vital.create({
            data: {
                mother_id: targetMother.mother_id,
                pregnancy_id: resolvedPregnancyId,
                recorded_date: parsedDate,
                period: normalizedPeriod,
                bp_systolic: systolic,
                bp_diastolic: diastolic,
                pulse_rate_bpm: pulse,
                weight_kg: weight,
                temperature_celsius: temperature,
                fetal_movement_count: kicks,
                symptoms: symptoms ? String(symptoms).trim() : null,
                notes: notes ? String(notes).trim() : null,
                sync_status: 'synced',
            },
        });

        const isHighBp = systolic >= 140 || diastolic >= 90;
        if (isHighBp) {
            const motherName = [targetMother.user?.first_name, targetMother.user?.last_name].filter(Boolean).join(' ') || 'A mother';
            const periodLabel = normalizedPeriod === 'morning' ? 'Morning' : 'Evening';
            const alertMessage = `${motherName} logged an elevated ${periodLabel} self-monitored BP of ${systolic}/${diastolic} mmHg.`;

            const recipientIds = new Set();
            if (targetMother.assigned_worker_id) {
                recipientIds.add(targetMother.assigned_worker_id);
            } else if (targetMother.created_by_id) {
                recipientIds.add(targetMother.created_by_id);
            }

            if (recipientIds.size === 0 && targetMother.user?.facility_id) {
                const facilityStaff = await prisma.user.findMany({
                    where: {
                        facility_id: targetMother.user.facility_id,
                        is_active: true,
                        role: { in: ['Midwife', 'Nurse', 'Doctor', 'Admin'] },
                    },
                    select: { user_id: true },
                    take: 5,
                });
                facilityStaff.forEach((s) => recipientIds.add(s.user_id));
            }

            for (const staffUserId of recipientIds) {
                try {
                    const notification = await prisma.notification.create({
                        data: {
                            user_id: staffUserId,
                            notification_type: 'self_monitoring_bp_alert',
                            notification_message: alertMessage,
                            is_read: false,
                            sync_status: 'synced',
                        },
                    });
                    if (req.socketService?.emitToUser) {
                        req.socketService.emitToUser(staffUserId, 'notification:new', {
                            ...notification,
                            category: 'clinical',
                            link: `/dashboard/maternal-records/${targetMother.mother_id}`,
                        });
                    }
                    sendPush.sendNotificationToUser(staffUserId, 'Elevated Self-Monitored BP', alertMessage, {
                        mother_id: targetMother.mother_id,
                        log_id: created.log_id,
                        type: 'self_monitoring_bp_alert',
                    }).catch(() => {});
                } catch {}
            }
        }

        return res.status(201).json({
            message: 'Self-monitoring vital log saved successfully',
            data: created,
            bp_flag: isHighBp ? 'high' : (systolic >= 130 || diastolic >= 80 ? 'elevated' : 'normal'),
        });
    } catch (error) {
        return next(error);
    }
};

const getMySelfMonitoringLogs = async (req, res, next) => {
    try {
        const mother = await resolveMotherForUser(req.user?.user_id);
        if (!mother) {
            return res.status(200).json({ message: 'No mother profile found', data: [] });
        }

        const where = { mother_id: mother.mother_id };
        const periodFilter = req.query?.period ? normalizePeriod(req.query.period) : null;
        if (periodFilter) {
            where.period = periodFilter;
        }

        const logs = await prisma.mother_Self_Vital.findMany({
            where,
            orderBy: [
                { recorded_date: 'desc' },
                { created_at: 'desc' },
            ],
            take: 180,
        });

        return res.status(200).json({
            message: 'Self-monitoring logs retrieved successfully',
            data: logs,
        });
    } catch (error) {
        return next(error);
    }
};

const getMotherSelfMonitoringLogs = async (req, res, next) => {
    try {
        const { mother_id } = req.params;
        if (!mother_id) {
            return res.status(400).json({ error: 'Mother ID is required.' });
        }

        const mother = await resolveMotherForUser(mother_id);
        if (!mother) {
            return res.status(404).json({ error: 'Mother profile not found.' });
        }

        if (!hasStaffAccessToMother(req.user, mother)) {
            return res.status(403).json({ error: 'Access denied for this maternal record.' });
        }

        const where = { mother_id: mother.mother_id };
        const periodFilter = req.query?.period ? normalizePeriod(req.query.period) : null;
        if (periodFilter) {
            where.period = periodFilter;
        }

        const logs = await prisma.mother_Self_Vital.findMany({
            where,
            orderBy: [
                { recorded_date: 'desc' },
                { created_at: 'desc' },
            ],
            take: 365,
        });

        return res.status(200).json({
            message: 'Mother self-monitoring logs retrieved successfully',
            data: logs,
        });
    } catch (error) {
        return next(error);
    }
};

const updateSelfMonitoringLog = async (req, res, next) => {
    try {
        const { log_id } = req.params;
        if (!log_id) {
            return res.status(400).json({ error: 'Log ID is required.' });
        }

        const existing = await prisma.mother_Self_Vital.findUnique({
            where: { log_id },
            include: { mother: true },
        });
        if (!existing) {
            return res.status(404).json({ error: 'Self-monitoring log not found.' });
        }

        if (req.user?.role === 'Mother' && existing.mother?.user_id !== req.user?.user_id) {
            return res.status(403).json({ error: 'You can only edit your own self-monitoring logs.' });
        }

        const updateData = {};
        if (req.body.period !== undefined) {
            const normalized = normalizePeriod(req.body.period);
            if (!normalized) return res.status(400).json({ error: 'Period must be morning or evening.' });
            updateData.period = normalized;
        }
        if (req.body.recorded_date !== undefined) {
            const d = new Date(req.body.recorded_date);
            if (Number.isNaN(d.getTime())) return res.status(400).json({ error: 'Invalid recorded date.' });
            updateData.recorded_date = d;
        }
        if (req.body.bp_systolic !== undefined) {
            const sys = parseOptionalInt(req.body.bp_systolic);
            if (sys === null || Number.isNaN(sys) || sys < 50 || sys > 260) {
                return res.status(400).json({ error: 'Systolic BP must be between 50 and 260 mmHg.' });
            }
            updateData.bp_systolic = sys;
        }
        if (req.body.bp_diastolic !== undefined) {
            const dia = parseOptionalInt(req.body.bp_diastolic);
            if (dia === null || Number.isNaN(dia) || dia < 30 || dia > 180) {
                return res.status(400).json({ error: 'Diastolic BP must be between 30 and 180 mmHg.' });
            }
            updateData.bp_diastolic = dia;
        }
        if (req.body.pulse_rate_bpm !== undefined) {
            const pulse = parseOptionalInt(req.body.pulse_rate_bpm);
            if (Number.isNaN(pulse)) return res.status(400).json({ error: 'Invalid pulse rate.' });
            updateData.pulse_rate_bpm = pulse;
        }
        if (req.body.weight_kg !== undefined) {
            const weight = parseOptionalFloat(req.body.weight_kg);
            if (Number.isNaN(weight)) return res.status(400).json({ error: 'Invalid weight.' });
            updateData.weight_kg = weight;
        }
        if (req.body.temperature_celsius !== undefined) {
            const temp = parseOptionalFloat(req.body.temperature_celsius);
            if (Number.isNaN(temp)) return res.status(400).json({ error: 'Invalid temperature.' });
            updateData.temperature_celsius = temp;
        }
        if (req.body.fetal_movement_count !== undefined) {
            const kicks = parseOptionalInt(req.body.fetal_movement_count);
            if (Number.isNaN(kicks)) return res.status(400).json({ error: 'Invalid fetal movement count.' });
            updateData.fetal_movement_count = kicks;
        }
        if (req.body.symptoms !== undefined) {
            updateData.symptoms = req.body.symptoms ? String(req.body.symptoms).trim() : null;
        }
        if (req.body.notes !== undefined) {
            updateData.notes = req.body.notes ? String(req.body.notes).trim() : null;
        }

        const updated = await prisma.mother_Self_Vital.update({
            where: { log_id },
            data: {
                ...updateData,
                version: { increment: 1 },
            },
        });

        return res.status(200).json({
            message: 'Self-monitoring log updated successfully',
            data: updated,
        });
    } catch (error) {
        return next(error);
    }
};

const deleteSelfMonitoringLog = async (req, res, next) => {
    try {
        const { log_id } = req.params;
        if (!log_id) {
            return res.status(400).json({ error: 'Log ID is required.' });
        }

        const existing = await prisma.mother_Self_Vital.findUnique({
            where: { log_id },
            include: { mother: true },
        });
        if (!existing) {
            return res.status(200).json({ message: 'Self-monitoring log already deleted' });
        }

        if (req.user?.role === 'Mother' && existing.mother?.user_id !== req.user?.user_id) {
            return res.status(403).json({ error: 'You can only delete your own self-monitoring logs.' });
        }

        await prisma.mother_Self_Vital.delete({
            where: { log_id },
        });

        return res.status(200).json({ message: 'Self-monitoring log deleted successfully' });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    createSelfMonitoringLog,
    getMySelfMonitoringLogs,
    getMotherSelfMonitoringLogs,
    updateSelfMonitoringLog,
    deleteSelfMonitoringLog,
};
