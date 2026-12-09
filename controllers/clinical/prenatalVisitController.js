const prisma = require('../../util/db');
const validate = require('../../util/validation');
const { evaluate_clinical_vitals, calculateTewsScore } = require('../../services/cdssRiskServices');
const { updateWithMVCC } = require('../../services/conflicResolution');
const { logAuditTrail } = require('../../services/auditService');
const { resolveEntityId } = require('../../middleware/idResolver');
const { getTransferVisitDateFilter, verifyFacilityWriteAccess, verifyFacilityReadAccess } = require('../../services/facilityTransferAccess');

const registerPrenatalVisit = async (req, res, next) => {
    try {
        const {
            pregnancy_id,
            health_worker_id,
            trimester,
            visit_number,
            age_of_gestation_weeks,
            weight_kg,
            temperature_celsius,
            pulse_rate_bpm,
            bp_diastolic,
            bp_systolic,
            fundic_height_cm,
            fetal_heart_tone_bpm,
            fetal_presentation,
            chief_complaint,
            danger_signs_observed,
            risk_level_assessed,
            has_vaginal_bleeding,
            has_pallor,
            has_edema,
            has_fever,
        } = req.body;

        let effectiveHealthWorkerId = health_worker_id || req.user?.user_id;
        if (!effectiveHealthWorkerId || req.user?.role === 'Mother') {
            const fallbackStaff = await prisma.user.findFirst({
                where: { role: { in: ['Doctor', 'Midwife', 'Nurse', 'RHUHead', 'BHW', 'SystemAdmin'] } }
            });
            if (fallbackStaff) {
                effectiveHealthWorkerId = fallbackStaff.user_id;
            }
        }

        if (
            !effectiveHealthWorkerId ||
            trimester === undefined ||
            visit_number === undefined ||
            age_of_gestation_weeks === undefined ||
            weight_kg === undefined ||
            temperature_celsius === undefined ||
            pulse_rate_bpm === undefined ||
            bp_diastolic === undefined ||
            bp_systolic === undefined
        ) {
            return res.status(400).json({ error: "Required fields are missing" });
        }

        const vitalsValidationErrors = validate.validateClinicalVitals(req.body);
        if (vitalsValidationErrors.length > 0) {
            return res.status(400).json({ error: "Invalid medical data provided", details: vitalsValidationErrors });
        }

        let targetPregnancyId = pregnancy_id;
        let pregnancy = (pregnancy_id && !pregnancy_id.startsWith("temp-"))
            ? await prisma.pregnancy.findUnique({
                where: { pregnancy_id: pregnancy_id },
                include: { mother: true }
            })
            : null;

        const effectiveMotherId = req.body.mother_id || req.body.motherId || (req.user?.role === 'Mother' ? req.user?.user_id : null);

        if (!pregnancy && effectiveMotherId) {
            const motherRecord = await prisma.mother.findFirst({
                where: { OR: [{ mother_id: effectiveMotherId }, { user_id: effectiveMotherId }] }
            });
            if (motherRecord) {
                pregnancy = await prisma.pregnancy.findFirst({
                    where: { mother_id: motherRecord.mother_id, pregnancy_status: "Active" },
                    orderBy: { date_of_registration: "desc" },
                    include: { mother: true }
                }) || await prisma.pregnancy.findFirst({
                    where: { mother_id: motherRecord.mother_id },
                    orderBy: { date_of_registration: "desc" },
                    include: { mother: true }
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
                            pregnancy_status: "Active",
                            sync_status: "synced"
                        },
                        include: { mother: true }
                    });
                }
            }
        }

        if (!pregnancy) {
            return res.status(404).json({ error: "Pregnancy not found" });
        }

        targetPregnancyId = pregnancy.pregnancy_id;

        const writeAccess = await verifyFacilityWriteAccess(pregnancy.mother_id, req.user);
        if (!writeAccess.allowed) {
            return res.status(403).json({ error: writeAccess.error });
        }

        let healthWorkerIdToUse = health_worker_id;
        let health_worker = health_worker_id
            ? await prisma.user.findUnique({ where: { user_id: health_worker_id } })
            : null;

        if (!health_worker) {
            const fallbackUser = req.user?.user_id
                ? await prisma.user.findUnique({ where: { user_id: req.user.user_id } })
                : await prisma.user.findFirst({ where: { is_active: true } });

            if (fallbackUser) {
                health_worker = fallbackUser;
                healthWorkerIdToUse = fallbackUser.user_id;
            } else {
                return res.status(404).json({ error: "Health worker not found" });
            }
        }

        const baselineVisit = await prisma.prenatalVisit.findFirst({
            where: {
                pregnancy_id: targetPregnancyId,
                trimester: 1,
            },
            orderBy: { visit_date: 'asc' },
        });

        const assessment = calculateTewsScore({
            vitals: req.body,
            mother: pregnancy.mother,
            pregnancy: pregnancy,
            baselineVisit: baselineVisit,
        });

        const defaultAssessedRisk = assessment.risk_level === "HIGH"
            ? "High Risk"
            : (assessment.risk_level === "MODERATE" ? "Moderate Risk" : "Low Risk");
        const finalRiskLevel = risk_level_assessed || defaultAssessedRisk;

        const parsedVisitDate = req.body.visit_date ? new Date(req.body.visit_date) : null;
        const validVisitDate = parsedVisitDate && !Number.isNaN(parsedVisitDate.getTime()) && parsedVisitDate <= new Date()
            ? parsedVisitDate
            : undefined;

        const newPrenatalVisit = await prisma.prenatalVisit.create({
            data: {
                pregnancy_id: targetPregnancyId,
                health_worker_id: healthWorkerIdToUse,
                ...(validVisitDate ? { visit_date: validVisitDate } : {}),
                trimester: trimester,
                visit_number: visit_number,
                age_of_gestation_weeks: age_of_gestation_weeks,
                weight_kg: weight_kg,
                temperature_celsius: temperature_celsius,
                pulse_rate_bpm: pulse_rate_bpm,
                bp_diastolic: bp_diastolic,
                bp_systolic: bp_systolic,
                fundic_height_cm: fundic_height_cm,
                fetal_heart_tone_bpm: fetal_heart_tone_bpm,
                fetal_presentation: fetal_presentation || null,
                chief_complaint: chief_complaint,
                danger_signs_observed: danger_signs_observed,
                risk_level_assessed: finalRiskLevel,
                has_vaginal_bleeding: Boolean(has_vaginal_bleeding),
                has_pallor: Boolean(has_pallor),
                has_edema: Boolean(has_edema),
                has_fever: Boolean(has_fever),
                sync_status: "synced",
            }
        });

        if (Number(visit_number) >= 8) {
            await prisma.pregnancy.update({
                where: { pregnancy_id: targetPregnancyId },
                data: { completed_8anc: true }
            });
        }

        let alertRecord = null;
        const normalizedFinalRisk = String(finalRiskLevel).toUpperCase();
        if (normalizedFinalRisk.includes("HIGH") || normalizedFinalRisk.includes("MODERATE")) {
            const severity = normalizedFinalRisk.includes("HIGH") ? "HIGH" : "MODERATE";
            alertRecord = await prisma.cDSS_Alert.create({
                data: {
                    pregnancy_id: targetPregnancyId,
                    visit_id: newPrenatalVisit.visit_id,
                    alert_type: severity === "HIGH" ? "CRITICAL_RISK" : "MODERATE_RISK",
                    alert_message: `TEWS Score: ${assessment.tews_score}. Risk level: ${finalRiskLevel}.${assessment.triggers?.length ? ` Triggers: ${assessment.triggers.slice(0, 3).join("; ")}.` : ""}${req.body.override_reason ? ` Clinical override: ${req.body.override_reason}` : ''}`,
                    severity: severity,
                },
            });
        }

        const cdssAssessment = {
            visit_id: newPrenatalVisit.visit_id,
            ...assessment,
            alert: alertRecord,
        };

        await logAuditTrail({
            userId: health_worker_id,
            tableName: 'prenatalVisit',
            actionType: 'CREATE',
            newState: newPrenatalVisit
        });

        try {
            const patientUserId = pregnancy?.mother?.user_id || (effectiveMotherId ? (await prisma.mother.findFirst({ where: { OR: [{ mother_id: effectiveMotherId }, { user_id: effectiveMotherId }] } }))?.user_id : null);
            const visitDate = req.body.visit_date ? new Date(req.body.visit_date) : new Date();
            const startOfDay = new Date(visitDate);
            startOfDay.setHours(0, 0, 0, 0);
            const endOfDay = new Date(visitDate);
            endOfDay.setHours(23, 59, 59, 999);

            if (patientUserId) {
                const pendingAppts = await prisma.appointment.findMany({
                    where: {
                        user_id: patientUserId,
                        appointment_date: {
                            gte: startOfDay,
                            lte: endOfDay,
                        },
                        status: {
                            notIn: ['completed', 'Completed', 'cancelled', 'Cancelled', 'rejected']
                        }
                    }
                });

                if (pendingAppts.length > 0) {
                    await prisma.appointment.updateMany({
                        where: {
                            appointment_id: { in: pendingAppts.map(a => a.appointment_id) }
                        },
                        data: {
                            status: 'completed',
                            sync_status: 'synced',
                            updated_at: new Date()
                        }
                    });
                }
            }
        } catch (autoApptErr) {}

        return res.status(200).json({
            message: "Prenatal visit registered successfully",
            prenatalVisit: newPrenatalVisit,
            cdssAssessment: cdssAssessment,
        });

    } catch (error) {
        return next(error);
    }
};

const updatePrenatalVisit = async (req, res, next) => {
    try {
        let { visit_id } = req.params;

        if (!visit_id) {
            return res.status(400).json({ error: "Visit ID is required" });
        }

        const { resolvedId, record: existing } = await resolveEntityId('prenatalVisit', visit_id, req.body);

        if (!resolvedId || !existing) {
            return res.status(404).json({ error: "Prenatal visit not found" });
        }

        visit_id = resolvedId;

        const vitalsValidationErrors = validate.validateClinicalVitals(req.body);
        if (vitalsValidationErrors.length > 0) {
            return res.status(400).json({ error: "Invalid medical data provided", details: vitalsValidationErrors });
        }

        const { strategy, version, ...clientData } = req.body;
        const formattedData = { ...clientData };

        if (formattedData.visit_number !== undefined && formattedData.visit_number !== null && formattedData.visit_number !== '') {
            formattedData.visit_number = parseInt(formattedData.visit_number, 10);
            if (formattedData.visit_number >= 8 && existing.pregnancy_id) {
                await prisma.pregnancy.update({
                    where: { pregnancy_id: existing.pregnancy_id },
                    data: { completed_8anc: true }
                });
            }
        }
        if (formattedData.age_of_gestation_weeks !== undefined && formattedData.age_of_gestation_weeks !== null && formattedData.age_of_gestation_weeks !== '') {
            formattedData.age_of_gestation_weeks = parseFloat(formattedData.age_of_gestation_weeks);
        }
        if (formattedData.trimester !== undefined && formattedData.trimester !== null && formattedData.trimester !== '') {
            formattedData.trimester = parseInt(formattedData.trimester, 10);
        }
        if (formattedData.bp_systolic !== undefined && formattedData.bp_systolic !== null && formattedData.bp_systolic !== '') {
            formattedData.bp_systolic = parseInt(formattedData.bp_systolic, 10);
        }
        if (formattedData.bp_diastolic !== undefined && formattedData.bp_diastolic !== null && formattedData.bp_diastolic !== '') {
            formattedData.bp_diastolic = parseInt(formattedData.bp_diastolic, 10);
        }
        if (formattedData.weight_kg !== undefined && formattedData.weight_kg !== null && formattedData.weight_kg !== '') {
            formattedData.weight_kg = parseFloat(formattedData.weight_kg);
        }
        if (formattedData.pulse_rate_bpm !== undefined && formattedData.pulse_rate_bpm !== null && formattedData.pulse_rate_bpm !== '') {
            formattedData.pulse_rate_bpm = parseInt(formattedData.pulse_rate_bpm, 10);
        }
        if (formattedData.temperature_celsius !== undefined && formattedData.temperature_celsius !== null && formattedData.temperature_celsius !== '') {
            formattedData.temperature_celsius = parseFloat(formattedData.temperature_celsius);
        }
        if (formattedData.fundic_height_cm !== undefined) {
            formattedData.fundic_height_cm = (formattedData.fundic_height_cm !== null && formattedData.fundic_height_cm !== '') ? parseFloat(formattedData.fundic_height_cm) : null;
        }
        if (formattedData.fetal_heart_tone_bpm !== undefined) {
            formattedData.fetal_heart_tone_bpm = (formattedData.fetal_heart_tone_bpm !== null && formattedData.fetal_heart_tone_bpm !== '') ? parseInt(formattedData.fetal_heart_tone_bpm, 10) : null;
        }
        if (formattedData.visit_date !== undefined && formattedData.visit_date) {
            formattedData.visit_date = new Date(formattedData.visit_date);
        }
        if (formattedData.has_vaginal_bleeding !== undefined) {
            formattedData.has_vaginal_bleeding = Boolean(formattedData.has_vaginal_bleeding);
        }
        if (formattedData.has_pallor !== undefined) {
            formattedData.has_pallor = Boolean(formattedData.has_pallor);
        }
        if (formattedData.has_edema !== undefined) {
            formattedData.has_edema = Boolean(formattedData.has_edema);
        }
        if (formattedData.has_fever !== undefined) {
            formattedData.has_fever = Boolean(formattedData.has_fever);
        }

        const mvccResult = await updateWithMVCC('prenatalVisit', visit_id, { version, ...formattedData }, {
            strategy,
            userId: req.user?.user_id || req.user?.id
        });

        if (!mvccResult.resolved) {
            return res.status(409).json({
                error: "Conflict detected requiring manual review",
                details: mvccResult
            });
        }

        const updatedVisit = mvccResult.record;
        const isExplicitOverride = Boolean(clientData.is_risk_overridden || clientData.override_reason);
        const cdssAssessment = await evaluate_clinical_vitals(updatedVisit.visit_id, {
            preserveExistingRisk: isExplicitOverride,
            overrideRiskLevel: isExplicitOverride ? clientData.risk_level_assessed : null,
            overrideReason: clientData.override_reason,
        });

        const freshVisit = await prisma.prenatalVisit.findUnique({
            where: { visit_id: updatedVisit.visit_id }
        });

        return res.status(200).json({
            message: "Prenatal visit successfully updated!",
            result: freshVisit || updatedVisit,
            strategyUsed: mvccResult.strategyUsed,
            cdssAssessment: cdssAssessment,
        });

    } catch (error) {
        return next(error);
    }
};

const deletePrenatalVisit = async (req, res, next) => {
    try {
        let { visit_id } = req.params;

        if (!visit_id) {
            return res.status(400).json({ error: "Visit ID is required" });
        }

        const { resolvedId, record: existingVisit } = await resolveEntityId('prenatalVisit', visit_id, req.query || req.body);

        if (!resolvedId || !existingVisit) {
            return res.status(200).json({ message: "Prenatal visit already deleted" });
        }

        visit_id = resolvedId;

        await prisma.prenatalVisit.delete({
            where: { visit_id: visit_id }
        });

        await logAuditTrail({
            userId: req.user?.user_id || req.user?.id || 'system',
            tableName: 'prenatalVisit',
            actionType: 'DELETE',
            previousState: existingVisit
        });

        return res.status(200).json({
            message: "Prenatal visit deleted successfully!",
        });

    } catch (error) {
        return next(error);
    }
};

const getAllPrenatalVisits = async (req, res, next) => {
    try {
        const isSuper = req.user?.role === 'SystemAdmin' || req.user?.role === 'SuperAdmin';
        const staffFacilityId = req.user?.facility_id;

        const whereCondition = isSuper ? {} : {
            OR: [
                { healthWorker: { facility_id: staffFacilityId } },
                {
                    pregnancy: {
                        mother: {
                            OR: [
                                { user: { facility_id: staffFacilityId } },
                                { facilityEnrollments: { some: { facility_id: staffFacilityId, status: 'Active' } } }
                            ]
                        }
                    }
                }
            ]
        };

        const prenatalVisits = await prisma.prenatalVisit.findMany({
            where: whereCondition,
            include: {
                healthWorker: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        facility: true,
                    }
                }
            }
        });

        return res.status(200).json({
            message: "All prenatal visit data retrieved successfully!",
            result: prenatalVisits,
        });

    } catch (error) {
        return next(error);
    }
};

const getPrenatalVisitById = async (req, res, next) => {
    try {
        const { visit_id } = req.params;

        if (!visit_id) {
            return res.status(400).json({ error: "Visit ID is required" });
        }

        const visitResult = await prisma.prenatalVisit.findUnique({
            where: {
                visit_id: visit_id
            },
            include: {
                pregnancy: {
                    select: {
                        pregnancy_id: true,
                        mother_id: true
                    }
                },
                healthWorker: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        facility: true,
                    }
                }
            }
        });

        if (!visitResult) {
            return res.status(404).json({ error: "Prenatal visit not found" });
        }

        const access = await verifyFacilityReadAccess(visitResult.pregnancy?.mother_id, req.user, visitResult.pregnancy_id);
        if (!access.allowed) {
            return res.status(403).json({ error: access.error });
        }

        if (access.dateFilter && access.dateFilter.lte && new Date(visitResult.visit_date) > new Date(access.dateFilter.lte)) {
            return res.status(403).json({ error: "Access denied. This visit occurred after the patient was transferred." });
        }

        return res.status(200).json({
            message: "Prenatal visit data retrieved successfully",
            result: visitResult
        });

    } catch (error) {
        return next(error);
    }
};

const getPrentalVisitByPregnancy = async (req, res, next) => {
    try {
        const { pregnancy_id } = req.params;

        if (!pregnancy_id) {
            return res.status(400).json({ error: "Pregnancy ID is required" });
        }

        const pregRecord = await prisma.pregnancy.findUnique({
            where: { pregnancy_id: pregnancy_id },
            select: { mother_id: true }
        });

        if (!pregRecord) {
            return res.status(404).json({ error: "Pregnancy not found" });
        }

        const access = await verifyFacilityReadAccess(pregRecord.mother_id, req.user, pregnancy_id);
        if (!access.allowed) {
            return res.status(403).json({ error: access.error });
        }

        const visitWhere = { pregnancy_id: pregnancy_id };
        if (access.dateFilter) visitWhere.visit_date = access.dateFilter;

        const visit = await prisma.prenatalVisit.findMany({
            where: visitWhere,
            include: {
                healthWorker: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        facility: true,
                    }
                }
            }
        });

        return res.status(200).json({
            message: "Prenatal visit data retrieved successfully",
            result: visit
        });

    } catch (error) {
        return next(error);
    }
};

const getAllPrenatalVisitsByMother = async (req, res, next) => {
    try {
        const { mother_id } = req.params;

        if (!mother_id) {
            return res.status(400).json({ error: "Mother ID is required" });
        }

        const motherRecord = await prisma.mother.findFirst({
            where: {
                OR: [
                    { mother_id: mother_id },
                    { user_id: mother_id }
                ]
            }
        });

        if (!motherRecord) {
            return res.status(404).json({ error: "Mother not found" });
        }

        const activePreg = await prisma.pregnancy.findFirst({
            where: { mother_id: motherRecord.mother_id },
            orderBy: { date_of_registration: 'desc' }
        });

        const access = await verifyFacilityReadAccess(motherRecord.mother_id, req.user, activePreg?.pregnancy_id);
        if (!access.allowed) {
            return res.status(403).json({ error: access.error });
        }

        const visitMotherWhere = { pregnancy: { mother_id: motherRecord.mother_id } };
        if (access.dateFilter) visitMotherWhere.visit_date = access.dateFilter;

        const visits = await prisma.prenatalVisit.findMany({
            where: visitMotherWhere,
            include: {
                healthWorker: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        facility: true,
                    }
                }
            }
        });

        return res.status(200).json({
            message: "Prenatal visit data retrieved successfully",
            result: visits
        });

    } catch (error) {
        return next(error);
    }
};

const getAllPrenatalVisitsByHealthWorker = async (req, res, next) => {
    try {
        const { health_worker_id } = req.params;

        if (!health_worker_id) {
            return res.status(400).json({ error: "Health Worker ID is required" });
        }

        if (!(await validate.isUserExist(health_worker_id))) {
            return res.status(404).json({ error: "Health worker not found" });
        }

        const visits = await prisma.prenatalVisit.findMany({
            where: {
                health_worker_id: health_worker_id
            },
            include: {
                healthWorker: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        facility: true,
                    }
                }
            }
        });

        return res.status(200).json({
            message: "Prenatal visit data retrieved successfully",
            result: visits
        });

    } catch (error) {
        return next(error);
    }
};

const getAllPrenatalVisitByFacility = async (req, res, next) => {
    try {
        const { facility_id } = req.params;

        if (!facility_id) {
            return res.status(400).json({ error: "Facility ID is required" });
        }

        const isSuper = req.user?.role === 'SystemAdmin' || req.user?.role === 'SuperAdmin';
        if (!isSuper && req.user?.facility_id !== facility_id) {
            return res.status(403).json({ error: "Cannot view prenatal visits from another facility." });
        }

        if (!(await validate.isFacilityExist(facility_id))) {
            return res.status(404).json({ error: "Facility not found" });
        }

        const visits = await prisma.prenatalVisit.findMany({
            where: {
                healthWorker: {
                    facility_id: facility_id
                }
            },
            include: {
                healthWorker: {
                    select: {
                        user_id: true,
                        first_name: true,
                        middle_name: true,
                        last_name: true,
                        role: true,
                        facility: true,
                    }
                }
            }
        });

        return res.status(200).json({
            message: "Prenatal visit data retrieved successfully",
            result: visits
        });

    } catch (error) {
        return next(error);
    }
};

const overrideRiskLevel = async (req, res, next) => {
    try {
        let { visit_id } = req.params;
        const { risk_level, override_reason, pregnancy_id, mother_id } = req.body;

        if (!risk_level) {
            return res.status(400).json({ error: "Risk level is required" });
        }

        const normalizedInput = String(risk_level).trim().toLowerCase();
        let canonicalRisk = "LOW";
        if (normalizedInput.includes("high") || normalizedInput.includes("critical")) {
            canonicalRisk = "HIGH";
        } else if (normalizedInput.includes("mod") || normalizedInput.includes("med")) {
            canonicalRisk = "MODERATE";
        } else if (normalizedInput.includes("low")) {
            canonicalRisk = "LOW";
        }

        let targetVisit = null;
        if (visit_id) {
            const { resolvedId, record } = await resolveEntityId('prenatalVisit', visit_id, req.body);
            if (resolvedId && record) {
                targetVisit = record;
                visit_id = resolvedId;
            }
        }

        if (!targetVisit && (pregnancy_id || mother_id)) {
            let targetPregId = pregnancy_id;
            if (!targetPregId && mother_id) {
                const preg = await prisma.pregnancy.findFirst({
                    where: { mother_id, pregnancy_status: "Active" },
                    orderBy: { date_of_registration: "desc" }
                });
                if (preg) targetPregId = preg.pregnancy_id;
            }

            if (targetPregId) {
                targetVisit = await prisma.prenatalVisit.findFirst({
                    where: { pregnancy_id: targetPregId },
                    orderBy: { visit_date: "desc" }
                });
                if (targetVisit) visit_id = targetVisit.visit_id;
            }
        }

        if (!targetVisit && visit_id) {
            targetVisit = await prisma.prenatalVisit.findUnique({
                where: { visit_id: visit_id }
            });
        }

        if (!targetVisit) {
            return res.status(404).json({ error: "Prenatal visit not found for risk override" });
        }

        const currentObservation = targetVisit.danger_signs_observed || "";
        const updatedObservation = override_reason
            ? (currentObservation ? `${currentObservation} | Override: ${override_reason}` : `Clinical Override: ${override_reason}`)
            : currentObservation;

        const updatedVisit = await prisma.prenatalVisit.update({
            where: { visit_id: targetVisit.visit_id },
            data: {
                risk_level_assessed: canonicalRisk,
                danger_signs_observed: updatedObservation || null,
                updated_at: new Date()
            }
        });

        if (canonicalRisk === "HIGH" || canonicalRisk === "MODERATE") {
            const existingAlert = await prisma.cDSS_Alert.findFirst({
                where: {
                    visit_id: targetVisit.visit_id,
                    is_resolved: false
                }
            });

            if (existingAlert) {
                await prisma.cDSS_Alert.update({
                    where: { alert_id: existingAlert.alert_id },
                    data: {
                        severity: canonicalRisk,
                        alert_type: canonicalRisk === "HIGH" ? "CRITICAL_RISK" : "MODERATE_RISK",
                        alert_message: `Clinical override to ${canonicalRisk} risk: ${override_reason || 'Staff assessment'}`
                    }
                });
            } else {
                await prisma.cDSS_Alert.create({
                    data: {
                        pregnancy_id: targetVisit.pregnancy_id,
                        visit_id: targetVisit.visit_id,
                        alert_type: canonicalRisk === "HIGH" ? "CRITICAL_RISK" : "MODERATE_RISK",
                        alert_message: `Clinical override to ${canonicalRisk} risk: ${override_reason || 'Staff assessment'}`,
                        severity: canonicalRisk
                    }
                });
            }
        } else if (canonicalRisk === "LOW") {
            await prisma.cDSS_Alert.updateMany({
                where: {
                    visit_id: targetVisit.visit_id,
                    is_resolved: false
                },
                data: {
                    is_resolved: true,
                    resolved_by: req.user?.user_id || 'Clinical Staff',
                    resolved_at: new Date()
                }
            });
        }

        await logAuditTrail({
            userId: req.user?.user_id,
            tableName: 'prenatalVisit',
            actionType: 'OVERRIDE_RISK',
            newState: {
                visit_id: targetVisit.visit_id,
                risk_level_assessed: canonicalRisk,
                override_reason: override_reason || null
            }
        });

        return res.status(200).json({
            message: `Risk level successfully overridden to ${canonicalRisk}`,
            prenatalVisit: updatedVisit,
            risk_level: canonicalRisk
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    registerPrenatalVisit,
    updatePrenatalVisit,
    deletePrenatalVisit,
    getAllPrenatalVisits,
    getPrentalVisitByPregnancy,
    getAllPrenatalVisitsByMother,
    getAllPrenatalVisitsByHealthWorker,
    getAllPrenatalVisitByFacility,
    getPrenatalVisitById,
    overrideRiskLevel
};