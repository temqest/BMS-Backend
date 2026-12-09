const fs = require('fs');
const path = require('path');
const {
    FACILITIES_BLUEPRINT,
    FEMALE_FIRST_NAMES,
    MALE_FIRST_NAMES,
    MIDDLE_NAMES,
    LAST_NAMES,
    BLOOD_TYPES,
    CIVIL_STATUSES,
    EXTERNAL_HOSPITALS,
    TIME_SLOTS,
    createPrng,
    pick,
    randInt,
    daysAgo,
    daysFromNow,
    dateOnlyIso,
    buildClinicalScenario,
} = require('./pili-demo-blueprints');

const API_BASE = (process.env.API_BASE_URL || 'http://localhost:6700/api/v1').replace(/\/+$/, '');
const MANIFEST_PATH = path.join(__dirname, 'demo-seed-manifest.json');

const SUPERADMIN_EMAIL = process.env.DEMO_SUPERADMIN_EMAIL;
const SUPERADMIN_PASSWORD = process.env.DEMO_SUPERADMIN_PASSWORD;
const STAFF_PASSWORD = process.env.DEMO_STAFF_PASSWORD;

let requestCounter = 0;

function loadManifest() {
    if (fs.existsSync(MANIFEST_PATH)) {
        try {
            return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
        } catch {}
    }
    return {
        apiBase: API_BASE,
        createdAt: new Date().toISOString(),
        facilities: {},
        staff: {},
        mothers: [],
        referrals: [],
        appointments: [],
        phasesCompleted: {},
    };
}

function saveManifest(manifest) {
    manifest.updatedAt = new Date().toISOString();
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiCall(endpoint, { method = 'GET', token = null, body = null } = {}) {
    const url = `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';

    for (let attempt = 1; attempt <= 5; attempt++) {
        requestCounter++;
        const res = await fetch(url, {
            method,
            headers,
            body: body !== null ? JSON.stringify(body) : undefined,
        });

        const remaining = res.headers.get('ratelimit-remaining');
        const resetSec = res.headers.get('ratelimit-reset');

        if (res.status === 429) {
            const waitMs = Math.max(5000, (Number(resetSec) || 60) * 1000 + 1500);
            console.log(`[RateLimit] 429 hit on ${method} ${endpoint}. Waiting ${Math.ceil(waitMs / 1000)}s...`);
            await sleep(waitMs);
            continue;
        }

        const text = await res.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = { raw: text };
        }

        if (remaining !== null && Number(remaining) <= 5 && Number(resetSec) > 0) {
            const waitMs = (Number(resetSec) + 2) * 1000;
            console.log(`[RateLimit] Remaining=${remaining}. Pausing ${Math.ceil(waitMs / 1000)}s for clean window reset...`);
            await sleep(waitMs);
        }

        if (!res.ok) {
            const errMsg = data?.error || data?.message || `HTTP ${res.status}`;
            const details = data?.details ? ` | ${JSON.stringify(data.details)}` : '';
            const err = new Error(`${method} ${endpoint} failed (${res.status}): ${errMsg}${details}`);
            err.status = res.status;
            err.body = data;
            if (res.status >= 500 && attempt < 4) {
                console.log(`[Retry ${attempt}] ${err.message}`);
                await sleep(1000 * attempt);
                continue;
            }
            throw err;
        }

        return data;
    }

    throw new Error(`Exceeded retry attempts for ${method} ${endpoint}`);
}

async function login(identifier, password) {
    const res = await apiCall('/auth/login', {
        method: 'POST',
        body: { identifier, password },
    });
    if (!res?.token) {
        throw new Error(`Login succeeded without token for ${identifier}`);
    }
    return res;
}

function generatePhoneNumber(prefix, seq) {
    const num = String(1000000 + seq).slice(-7);
    return `${prefix}${num}`;
}

async function runPhase1(manifest, superToken) {
    console.log('\n=== PHASE 1: Provisioning 2 RHUs and 26 BHS via SuperAdmin API ===');
    const existingRes = await apiCall('/facility/getAll', { token: superToken });
    const existingByName = new Map(
        (existingRes?.result || []).map((f) => [f.facility_name.toLowerCase(), f])
    );

    let created = 0;
    let skipped = 0;

    for (const bp of FACILITIES_BLUEPRINT) {
        if (manifest.facilities[bp.key]?.facility_id) {
            skipped++;
            continue;
        }

        const existing = existingByName.get(bp.facility_name.toLowerCase());
        if (existing) {
            manifest.facilities[bp.key] = {
                ...bp,
                facility_id: existing.facility_id,
            };
            skipped++;
            continue;
        }

        const res = await apiCall('/facility/register', {
            method: 'POST',
            token: superToken,
            body: {
                facility_name: bp.facility_name,
                type: bp.type,
                address: bp.address,
                contact_number: bp.contact_number,
                email: bp.email,
            },
        });

        const fac = res?.result;
        if (!fac?.facility_id) {
            throw new Error(`Failed to obtain facility_id for ${bp.facility_name}`);
        }

        manifest.facilities[bp.key] = {
            ...bp,
            facility_id: fac.facility_id,
        };
        created++;
        saveManifest(manifest);
    }

    manifest.phasesCompleted.phase1 = true;
    saveManifest(manifest);
    console.log(`Phase 1 complete: ${created} created, ${skipped} existing/skipped. Total facilities: ${Object.keys(manifest.facilities).length}`);
}

async function runPhase2(manifest, superToken) {
    console.log('\n=== PHASE 2: Provisioning Healthcare Staff (RHU 7-8, BHS 3-5) via SuperAdmin API ===');
    const rng = createPrng(20260402);
    const existingStaffRes = await apiCall('/user/facility', { token: superToken });
    const existingByEmail = new Map(
        (existingStaffRes?.result || [])
            .filter((u) => u.email)
            .map((u) => [u.email.toLowerCase(), u])
    );

    let staffSeq = 1;
    let created = 0;
    let skipped = 0;

    for (const bp of FACILITIES_BLUEPRINT) {
        const fac = manifest.facilities[bp.key];
        if (!fac?.facility_id) {
            throw new Error(`Missing facility_id for ${bp.key}. Run phase 1 first.`);
        }

        if (!manifest.staff[bp.key]) {
            manifest.staff[bp.key] = [];
        }

        for (let idx = 0; idx < bp.staffRoles.length; idx++) {
            const role = bp.staffRoles[idx];
            const slug = bp.key.replace(/[^a-z0-9]/g, '');
            const email = `${role.toLowerCase()}${idx + 1}.${slug}@pili-demo.health.ph`;

            const alreadyInManifest = manifest.staff[bp.key].find((s) => s.email === email);
            if (alreadyInManifest?.user_id) {
                staffSeq++;
                skipped++;
                continue;
            }

            const existing = existingByEmail.get(email.toLowerCase());
            if (existing) {
                manifest.staff[bp.key].push({
                    user_id: existing.user_id,
                    email: existing.email,
                    role: existing.role,
                    first_name: existing.first_name,
                    last_name: existing.last_name,
                    facility_id: fac.facility_id,
                    facility_key: bp.key,
                });
                staffSeq++;
                skipped++;
                continue;
            }

            const isMale = (role === 'Doctor' && idx % 2 === 1) || (role === 'Admin' && idx % 3 === 0) || rng() < 0.22;
            const first_name = isMale ? pick(rng, MALE_FIRST_NAMES) : pick(rng, FEMALE_FIRST_NAMES);
            const middle_name = pick(rng, MIDDLE_NAMES);
            const last_name = LAST_NAMES[(staffSeq * 7 + idx * 3) % LAST_NAMES.length];
            const phone_number = generatePhoneNumber('0917', 610000 + staffSeq);
            staffSeq++;

            const res = await apiCall('/auth/create-staff', {
                method: 'POST',
                token: superToken,
                body: {
                    first_name,
                    middle_name,
                    last_name,
                    role,
                    email,
                    password: STAFF_PASSWORD,
                    phone_number,
                    address: `${bp.barangay}, Pili, Camarines Sur`,
                    facility_id: fac.facility_id,
                },
            });

            const user = res?.user;
            if (!user?.user_id) {
                throw new Error(`Failed to create staff ${email}`);
            }

            manifest.staff[bp.key].push({
                user_id: user.user_id,
                email,
                role,
                first_name,
                last_name,
                facility_id: fac.facility_id,
                facility_key: bp.key,
            });
            created++;
        }
        saveManifest(manifest);
    }

    manifest.phasesCompleted.phase2 = true;
    saveManifest(manifest);
    const totalStaff = Object.values(manifest.staff).reduce((sum, arr) => sum + arr.length, 0);
    console.log(`Phase 2 complete: ${created} created, ${skipped} skipped. Total staff: ${totalStaff}`);
}

async function runWithConcurrency(items, limit, workerFn) {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            await workerFn(items[index], index);
        }
    });
    await Promise.all(workers);
}

async function getFacilityStaffTokens(manifest) {
    const tokens = {};
    await runWithConcurrency(FACILITIES_BLUEPRINT, 4, async (bp) => {
        const staffList = manifest.staff[bp.key] || [];
        const clinicalStaff = staffList.find((s) => ['Midwife', 'Nurse', 'Doctor'].includes(s.role)) || staffList[0];
        if (!clinicalStaff) {
            throw new Error(`No staff available for facility ${bp.key}`);
        }
        const loginRes = await login(clinicalStaff.email, STAFF_PASSWORD);
        tokens[bp.key] = {
            token: loginRes.token,
            staff: clinicalStaff,
            allStaff: staffList,
        };
    });
    return tokens;
}

async function runPhase3(manifest, facilityAuth) {
    console.log('\n=== PHASE 3: Registering Mothers & Pregnancies via Facility Staff APIs ===');
    const rng = createPrng(20260403);

    const existingByKey = new Map(manifest.mothers.map((m) => [m.key, m]));
    let motherSeq = 1;
    let mothersCreated = 0;
    let pregnanciesCreated = 0;

    for (const bp of FACILITIES_BLUEPRINT) {
        const fac = manifest.facilities[bp.key];
        const auth = facilityAuth[bp.key];
        const clinicalWorkers = auth.allStaff.filter((s) => s.role !== 'Admin');
        const workersPool = clinicalWorkers.length ? clinicalWorkers : auth.allStaff;

        for (let i = 0; i < bp.motherCount; i++) {
            const key = `${bp.key}-m${String(i + 1).padStart(2, '0')}`;
            let entry = existingByKey.get(key);

            let archetype = 'LOW';
            if (i === 0) {
                archetype = 'HIGH';
            } else if (i === 1 || (bp.motherCount >= 8 && i === 2)) {
                archetype = 'MODERATE';
            } else if (bp.type === 'RHU' && i === 3) {
                archetype = 'HIGH';
            } else if (rng() < 0.14) {
                archetype = 'MODERATE';
            }

            const isDelivered = i === bp.motherCount - 1 || (bp.type === 'RHU' && i === bp.motherCount - 2) || (bp.motherCount >= 8 && i === bp.motherCount - 2);

            if (!entry) {
                let age;
                if (archetype === 'MODERATE' && rng() < 0.35) {
                    age = rng() < 0.5 ? randInt(rng, 17, 18) : randInt(rng, 36, 40);
                } else if (archetype === 'HIGH' && rng() < 0.35) {
                    age = randInt(rng, 35, 41);
                } else {
                    age = randInt(rng, 20, 33);
                }

                const birthDate = new Date();
                birthDate.setFullYear(birthDate.getFullYear() - age);
                birthDate.setMonth(randInt(rng, 0, 11));
                birthDate.setDate(randInt(rng, 1, 27));

                const first_name = FEMALE_FIRST_NAMES[(motherSeq * 5 + i * 3) % FEMALE_FIRST_NAMES.length];
                const middle_name = MIDDLE_NAMES[(motherSeq * 3 + i) % MIDDLE_NAMES.length];
                const last_name = LAST_NAMES[(motherSeq * 11 + i * 7) % LAST_NAMES.length];
                const phone_number = generatePhoneNumber('0927', 710000 + motherSeq);
                const email = `mother.${key.replace(/[^a-z0-9]/g, '')}@pili-demo.patient.ph`;
                const family_serial_no = `PILIDEMO-2026-${String(motherSeq).padStart(4, '0')}`;
                const civil_status = age < 20 ? 'Single' : pick(rng, CIVIL_STATUSES);
                const blood_type = pick(rng, BLOOD_TYPES);
                const zone = randInt(rng, 1, 6);
                const address = `Zone ${zone}, Barangay ${bp.barangay}, Pili, Camarines Sur`;
                const assignedWorker = workersPool[i % workersPool.length];

                const scenario = buildClinicalScenario(rng, archetype, isDelivered, age);

                const mRes = await apiCall('/mother/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        first_name,
                        middle_name,
                        last_name,
                        address,
                        phone_number,
                        email,
                        facility_id: fac.facility_id,
                        assigned_worker_id: assignedWorker.user_id,
                        family_serial_no,
                        birth_date: dateOnlyIso(birthDate),
                        civil_status,
                        blood_type,
                    },
                });

                if (mRes?.already_exists) {
                    throw new Error(`Unexpected mother collision for ${key} (${family_serial_no})`);
                }
                const motherObj = mRes?.result?.mother || mRes?.mother;
                const userObj = mRes?.result?.user || mRes?.user;
                if (!motherObj?.mother_id || !userObj?.user_id) {
                    throw new Error(`Mother registration missing IDs for ${key}`);
                }

                entry = {
                    key,
                    facility_key: bp.key,
                    facility_id: fac.facility_id,
                    parent_rhu: bp.parentRhu,
                    mother_id: motherObj.mother_id,
                    user_id: userObj.user_id,
                    assigned_worker_id: assignedWorker.user_id,
                    full_name: `${first_name} ${last_name}`,
                    family_serial_no,
                    age,
                    archetype,
                    subScenario: scenario.subScenario,
                    isDelivered,
                    scenario,
                    pregnancy_id: null,
                    visit_ids: [],
                    supplement_ids: [],
                    lab_ids: [],
                    delivery_id: null,
                    postpartum_ids: [],
                    transferred_to_rhu: null,
                };

                manifest.mothers.push(entry);
                existingByKey.set(key, entry);
                mothersCreated++;
            }

            if (!entry.pregnancy_id) {
                const pRes = await apiCall('/pregnancy/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        motherId: entry.mother_id,
                        ...entry.scenario.pregnancy,
                    },
                });
                const preg = pRes?.pregnancy;
                if (!preg?.pregnancy_id) {
                    throw new Error(`Pregnancy registration failed for ${key}`);
                }
                entry.pregnancy_id = preg.pregnancy_id;
                pregnanciesCreated++;
            }

            motherSeq++;
        }
        saveManifest(manifest);
    }

    manifest.phasesCompleted.phase3 = true;
    saveManifest(manifest);
    console.log(`Phase 3 complete: ${mothersCreated} mothers created, ${pregnanciesCreated} pregnancies created. Total mothers: ${manifest.mothers.length}`);
}

async function runPhase4(manifest, facilityAuth) {
    console.log('\n=== PHASE 4: Recording Chronological Prenatal Vitals, CDSS Alerts, Prescriptions & Labs ===');
    let visitsCreated = 0;
    let supplementsCreated = 0;
    let labsCreated = 0;
    let highRiskAlerts = 0;
    let moderateRiskAlerts = 0;
    let processedCount = 0;

    await runWithConcurrency(manifest.mothers, 4, async (entry) => {
        const auth = facilityAuth[entry.facility_key];

        if (!entry.visit_ids || entry.visit_ids.length < entry.scenario.visits.length) {
            entry.visit_ids = entry.visit_ids || [];
            for (let vIdx = entry.visit_ids.length; vIdx < entry.scenario.visits.length; vIdx++) {
                const v = entry.scenario.visits[vIdx];
                const vRes = await apiCall('/prenatal-visit/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        pregnancy_id: entry.pregnancy_id,
                        health_worker_id: entry.assigned_worker_id,
                        ...v,
                    },
                });
                const visit = vRes?.prenatalVisit;
                if (!visit?.visit_id) {
                    throw new Error(`Visit creation failed for ${entry.key} visit #${vIdx + 1}`);
                }
                entry.visit_ids.push(visit.visit_id);
                visitsCreated++;
                const sev = vRes?.cdssAssessment?.alert?.severity;
                if (sev === 'HIGH') highRiskAlerts++;
                if (sev === 'MODERATE') moderateRiskAlerts++;
            }
        }

        if (!entry.supplement_ids || entry.supplement_ids.length < entry.scenario.prescriptions.length) {
            entry.supplement_ids = entry.supplement_ids || [];
            for (let sIdx = entry.supplement_ids.length; sIdx < entry.scenario.prescriptions.length; sIdx++) {
                const rx = entry.scenario.prescriptions[sIdx];
                const targetVisitId = entry.visit_ids[Math.min(rx.visitIndex, entry.visit_ids.length - 1)];
                const sRes = await apiCall('/supplement/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        pregnancy_id: entry.pregnancy_id,
                        visit_id: targetVisitId,
                        supplement_type: rx.supplement_type,
                        tablets_given_count: rx.tablets_given_count,
                        date_given: rx.date_given,
                    },
                });
                const rec = sRes?.supplement_record || sRes?.data || sRes?.result;
                entry.supplement_ids.push(rec?.supplement_id || `ok-${sIdx}`);
                supplementsCreated++;
            }
        }

        if (!entry.lab_ids || entry.lab_ids.length < entry.scenario.labs.length) {
            entry.lab_ids = entry.lab_ids || [];
            for (let lIdx = entry.lab_ids.length; lIdx < entry.scenario.labs.length; lIdx++) {
                const lab = entry.scenario.labs[lIdx];
                const targetVisitId = entry.visit_ids[Math.min(lab.visitIndex, entry.visit_ids.length - 1)];
                const lRes = await apiCall('/lab-screening/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        pregnancy_id: entry.pregnancy_id,
                        visit_id: targetVisitId,
                        screening_type: lab.screening_type,
                        result: lab.result,
                        date_of_screening: lab.date_of_screening,
                        remarks: lab.remarks,
                    },
                });
                const rec = lRes?.lab_screening || lRes?.data || lRes?.result;
                entry.lab_ids.push(rec?.screening_id || `ok-${lIdx}`);
                labsCreated++;
            }
        }

        processedCount++;
        if (processedCount % 20 === 0 || processedCount === manifest.mothers.length) {
            saveManifest(manifest);
            console.log(`  Progress: ${processedCount}/${manifest.mothers.length} mothers processed (visits=${visitsCreated}, rx=${supplementsCreated}, labs=${labsCreated}, alerts H:${highRiskAlerts} M:${moderateRiskAlerts})`);
        }
    });

    manifest.phasesCompleted.phase4 = true;
    saveManifest(manifest);
    console.log(`Phase 4 complete: ${visitsCreated} visits, ${supplementsCreated} prescriptions, ${labsCreated} lab screenings.`);
}

async function runPhase5(manifest, facilityAuth) {
    console.log('\n=== PHASE 5: Recording Deliveries, Newborns & Postpartum Visits ===');
    let deliveriesCreated = 0;
    let followUpsCreated = 0;

    for (const entry of manifest.mothers) {
        if (!entry.isDelivered || !entry.scenario.delivery) continue;
        const auth = facilityAuth[entry.facility_key];

        if (!entry.delivery_id) {
            const { followUpPostpartum, ...deliveryPayload } = entry.scenario.delivery;
            const dRes = await apiCall('/delivery-outcome/register', {
                method: 'POST',
                token: auth.token,
                body: {
                    pregnancy_id: entry.pregnancy_id,
                    ...deliveryPayload,
                },
            });
            const delivery = dRes?.data;
            if (!delivery?.delivery_id) {
                throw new Error(`Delivery registration failed for ${entry.key}`);
            }
            entry.delivery_id = delivery.delivery_id;
            deliveriesCreated++;

            if (followUpPostpartum && deliveriesCreated <= 18) {
                const ppRes = await apiCall('/postpartum-visit/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        delivery_id: entry.delivery_id,
                        ...followUpPostpartum,
                    },
                });
                entry.postpartum_ids = entry.postpartum_ids || [];
                entry.postpartum_ids.push(ppRes?.data?.postpartum_visit_id || 'ok');
                followUpsCreated++;
            }
            saveManifest(manifest);
        }
    }

    manifest.phasesCompleted.phase5 = true;
    saveManifest(manifest);
    console.log(`Phase 5 complete: ${deliveriesCreated} deliveries (+ newborns & 24h postpartum visits), ${followUpsCreated} 7-day follow-up postpartum visits.`);
}

async function runPhase6(manifest, facilityAuth) {
    console.log('\n=== PHASE 6: Creating & Processing Inter-Clinic Referrals (BHS->RHU & RHU->Hospital) ===');
    if (manifest.phasesCompleted.phase6 && manifest.referrals.length > 0) {
        console.log(`Phase 6 already completed (${manifest.referrals.length} referrals). Skipping.`);
        return;
    }

    const rhu1Id = manifest.facilities.rhu1.facility_id;
    const rhu2Id = manifest.facilities.rhu2.facility_id;
    const rhu1Token = facilityAuth.rhu1.token;
    const rhu2Token = facilityAuth.rhu2.token;

    const existingPregIds = new Set(manifest.referrals.map((r) => r.pregnancy_id));
    let created = 0;
    let responded = 0;

    const rhu1AcceptedBhs = new Set(['bhs-anayan', 'bhs-san-vicente', 'bhs-old-san-roque']);
    const rhu2AcceptedBhs = new Set(['bhs-cadlan', 'bhs-palestina']);

    const bhsMothersHighOrMod = manifest.mothers.filter(
        (m) => m.parent_rhu && !m.isDelivered && (m.archetype === 'HIGH' || m.archetype === 'MODERATE')
    );

    const byFacility = new Map();
    for (const m of bhsMothersHighOrMod) {
        if (!byFacility.has(m.facility_key)) byFacility.set(m.facility_key, []);
        byFacility.get(m.facility_key).push(m);
    }

    let bhsIndex = 0;
    for (const [facKey, list] of byFacility.entries()) {
        const candidate = list.find((m) => m.archetype === 'HIGH') || list[0];
        if (!candidate || existingPregIds.has(candidate.pregnancy_id)) {
            bhsIndex++;
            continue;
        }

        const toRhuKey = candidate.parent_rhu;
        const toFacilityId = toRhuKey === 'rhu1' ? rhu1Id : rhu2Id;
        const rhuToken = toRhuKey === 'rhu1' ? rhu1Token : rhu2Token;
        const bhsToken = facilityAuth[facKey].token;

        const reasonMap = {
            severe_preeclampsia: 'Severe preeclampsia (BP >= 160/110 mmHg, +3 proteinuria, headache) requiring urgent physician evaluation and MgSO4 assessment.',
            bp_velocity_surge: 'Acute gestational hypertension surge (+30/+15 mmHg from T1 baseline) with bipedal edema; referred for obstetric co-management.',
            vaginal_bleeding: 'Active painless antepartum vaginal spotting; referred urgently to RHU physician for speculum assessment and ultrasound.',
            febrile_tachycardia: 'High-grade fever (>= 38.3 C) with maternal tachycardia; referred for IV hydration and infectious workup.',
            prior_cs_pph: 'High-risk pregnancy with prior Cesarean section, PPH history, and Stage 1 hypertension; referred for RHU birth plan review.',
            cardiac_high_risk: 'Known maternal cardiac condition with exertional dyspnea and tachycardia; referred for physician clearance.',
        };
        const reason = reasonMap[candidate.subScenario] || 'High/Moderate TEWS risk score on prenatal consultation; referred to supervising RHU for specialist review.';

        const refRes = await apiCall('/referral/register', {
            method: 'POST',
            token: bhsToken,
            body: {
                pregnancy_id: candidate.pregnancy_id,
                from_facility_id: candidate.facility_id,
                to_facility_id: toFacilityId,
                reason,
            },
        });
        const referral = refRes?.data;
        if (!referral?.referral_id) {
            throw new Error(`Referral creation failed for ${candidate.key}`);
        }

        let finalStatus = 'pending';
        if (rhu1AcceptedBhs.has(facKey) || rhu2AcceptedBhs.has(facKey)) {
            await apiCall(`/referral/respond/${referral.referral_id}`, {
                method: 'PUT',
                token: rhuToken,
                body: {
                    status: 'accepted',
                    response_notes: 'Patient admitted under RHU high-risk maternal monitoring; laboratory workup and physician review scheduled.',
                    outcome: 'Accepted for RHU continuity of care',
                },
            });
            finalStatus = 'accepted';
            candidate.transferred_to_rhu = toRhuKey;
            responded++;
        } else if (bhsIndex % 3 === 0) {
            await apiCall(`/referral/respond/${referral.referral_id}`, {
                method: 'PUT',
                token: rhuToken,
                body: {
                    status: 'completed',
                    response_notes: 'Evaluated by RHU physician; antihypertensive and lab plan finalized and returned to BHS for close follow-up.',
                    outcome: 'Stabilized and co-managed with BHS',
                    is_completed: true,
                },
            });
            finalStatus = 'completed';
            responded++;
        } else if (bhsIndex === 11 || bhsIndex === 22) {
            await apiCall(`/referral/respond/${referral.referral_id}`, {
                method: 'PUT',
                token: rhuToken,
                body: {
                    status: 'declined',
                    response_notes: 'Repeat BP normalized after rest; advised continued weekly monitoring at BHS with direct escalation if BP >= 140/90.',
                    outcome: 'Managed at BHS level',
                    is_completed: false,
                },
            });
            finalStatus = 'declined';
            responded++;
        }

        manifest.referrals.push({
            referral_id: referral.referral_id,
            pregnancy_id: candidate.pregnancy_id,
            mother_key: candidate.key,
            from_facility_key: facKey,
            to_facility_key: toRhuKey,
            external_facility_name: null,
            status: finalStatus,
        });
        existingPregIds.add(candidate.pregnancy_id);
        created++;
        bhsIndex++;
        saveManifest(manifest);
    }

    const rhuHighRisk = manifest.mothers.filter(
        (m) => !m.parent_rhu && !m.isDelivered && (m.archetype === 'HIGH' || m.archetype === 'MODERATE')
    );

    let extCount = 0;
    for (const candidate of rhuHighRisk) {
        if (extCount >= 8) break;
        if (existingPregIds.has(candidate.pregnancy_id)) continue;

        const rhuToken = facilityAuth[candidate.facility_key].token;
        const hospitalName = EXTERNAL_HOSPITALS[extCount % EXTERNAL_HOSPITALS.length];

        const refRes = await apiCall('/referral/register', {
            method: 'POST',
            token: rhuToken,
            body: {
                pregnancy_id: candidate.pregnancy_id,
                from_facility_id: candidate.facility_id,
                external_facility_name: hospitalName,
                reason: `Tertiary CEmONC referral for ${candidate.subScenario.replace(/_/g, ' ')} requiring OB-GYN specialist evaluation and hospital delivery readiness.`,
            },
        });
        const referral = refRes?.data;
        if (!referral?.referral_id) continue;

        manifest.referrals.push({
            referral_id: referral.referral_id,
            pregnancy_id: candidate.pregnancy_id,
            mother_key: candidate.key,
            from_facility_key: candidate.facility_key,
            to_facility_key: null,
            external_facility_name: hospitalName,
            status: 'pending',
        });
        existingPregIds.add(candidate.pregnancy_id);
        created++;
        extCount++;
        saveManifest(manifest);
    }

    manifest.phasesCompleted.phase6 = true;
    saveManifest(manifest);
    console.log(`Phase 6 complete: ${created} referrals created, ${responded} RHU responses processed.`);
}

async function runPhase7(manifest, facilityAuth) {
    console.log('\n=== PHASE 7: Booking Conflict-Free Appointments (Upcoming & Completed History) ===');
    if (manifest.phasesCompleted.phase7 && manifest.appointments.length > 0) {
        console.log(`Phase 7 already completed (${manifest.appointments.length} appointments). Skipping.`);
        return;
    }

    const rng = createPrng(20260407);
    const existingKeys = new Set(manifest.appointments.map((a) => a.tag));
    let created = 0;
    let updated = 0;

    for (let idx = 0; idx < manifest.mothers.length; idx++) {
        const entry = manifest.mothers[idx];
        const activeFacilityKey = entry.transferred_to_rhu || entry.facility_key;
        const activeFacilityId = manifest.facilities[activeFacilityKey].facility_id;
        const auth = facilityAuth[activeFacilityKey];

        if (!entry.isDelivered) {
            const upTag = `${entry.key}-upcoming`;
            if (!existingKeys.has(upTag)) {
                const offsetDays = entry.archetype === 'HIGH'
                    ? randInt(rng, 1, 5)
                    : (entry.archetype === 'MODERATE' ? randInt(rng, 3, 10) : randInt(rng, 7, 24));
                const apptDate = daysFromNow(offsetDays, 9, 0);
                const slot = TIME_SLOTS[(idx * 3) % TIME_SLOTS.length];
                const apptType = entry.archetype === 'HIGH' ? 'Consultation' : 'Prenatal Visit';
                const reason = entry.archetype === 'HIGH'
                    ? 'Close high-risk BP and maternal-fetal re-evaluation'
                    : (entry.archetype === 'MODERATE' ? 'Short-interval moderate-risk prenatal follow-up' : 'Routine scheduled antenatal checkup');

                const res = await apiCall('/appointment/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        user_id: entry.user_id,
                        facility_id: activeFacilityId,
                        appointment_date: dateOnlyIso(apptDate),
                        appointment_time: slot,
                        appointment_type: apptType,
                        reason,
                    },
                });
                const appt = res?.data;
                if (appt?.appointment_id) {
                    manifest.appointments.push({
                        tag: upTag,
                        appointment_id: appt.appointment_id,
                        mother_key: entry.key,
                        facility_key: activeFacilityKey,
                        status: 'scheduled',
                    });
                    existingKeys.add(upTag);
                    created++;
                }
            }
        } else {
            const ppTag = `${entry.key}-postpartum`;
            if (!existingKeys.has(ppTag)) {
                const apptDate = daysFromNow(randInt(rng, 5, 20), 10, 0);
                const slot = TIME_SLOTS[(idx * 5) % TIME_SLOTS.length];
                const res = await apiCall('/appointment/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        user_id: entry.user_id,
                        facility_id: activeFacilityId,
                        appointment_date: dateOnlyIso(apptDate),
                        appointment_time: slot,
                        appointment_type: 'Postpartum Checkup',
                        reason: '6-week postpartum maternal checkup and family planning follow-up',
                    },
                });
                const appt = res?.data;
                if (appt?.appointment_id) {
                    manifest.appointments.push({
                        tag: ppTag,
                        appointment_id: appt.appointment_id,
                        mother_key: entry.key,
                        facility_key: activeFacilityKey,
                        status: 'scheduled',
                    });
                    existingKeys.add(ppTag);
                    created++;
                }
            }
        }

        if (idx % 5 === 0) {
            const pastTag = `${entry.key}-past`;
            if (!existingKeys.has(pastTag)) {
                const pastDate = daysAgo(randInt(rng, 7, 30), 9, 0);
                const slot = TIME_SLOTS[(idx * 2 + 1) % TIME_SLOTS.length];
                const pastStatus = idx % 25 === 0 ? 'missed' : 'completed';

                const res = await apiCall('/appointment/register', {
                    method: 'POST',
                    token: auth.token,
                    body: {
                        user_id: entry.user_id,
                        facility_id: activeFacilityId,
                        appointment_date: dateOnlyIso(pastDate),
                        appointment_time: slot,
                        appointment_type: 'Prenatal Visit',
                        reason: 'Scheduled prenatal visit',
                    },
                });
                const appt = res?.data;
                if (appt?.appointment_id) {
                    await apiCall(`/appointment/update/${appt.appointment_id}`, {
                        method: 'PUT',
                        token: auth.token,
                        body: {
                            status: pastStatus,
                            version: appt.version,
                        },
                    });
                    manifest.appointments.push({
                        tag: pastTag,
                        appointment_id: appt.appointment_id,
                        mother_key: entry.key,
                        facility_key: activeFacilityKey,
                        status: pastStatus,
                    });
                    existingKeys.add(pastTag);
                    created++;
                    updated++;
                }
            }
        }

        if ((idx + 1) % 30 === 0 || idx === manifest.mothers.length - 1) {
            saveManifest(manifest);
        }
    }

    manifest.phasesCompleted.phase7 = true;
    saveManifest(manifest);
    console.log(`Phase 7 complete: ${created} appointments booked, ${updated} past appointments transitioned to completed/missed.`);
}

async function runVerify(manifest, superToken) {
    console.log('\n=== FINAL VERIFICATION VIA LIVE BACKEND API ===');
    const [facilitiesRes, overviewRes, reportsRes, dbStatsRes, staffRes, referralsRes] = await Promise.all([
        apiCall('/facility/getAll', { token: superToken }),
        apiCall('/facility/overview', { token: superToken }),
        apiCall('/facility/municipal-reports', { token: superToken }),
        apiCall('/facility/database-stats', { token: superToken }),
        apiCall('/user/facility', { token: superToken }),
        apiCall('/referral/getAll', { token: superToken }),
    ]);

    const facilities = facilitiesRes?.result || [];
    const rhus = facilities.filter((f) => f.type === 'RHU');
    const bhs = facilities.filter((f) => f.type === 'BHS');

    const overview = overviewRes?.result;
    const reports = reportsRes?.result;
    const dbStats = dbStatsRes?.result;
    const staff = staffRes?.result || [];
    const referrals = referralsRes?.data || [];

    const staffByFac = {};
    for (const s of staff) {
        if (s.facility_id) {
            staffByFac[s.facility_id] = (staffByFac[s.facility_id] || 0) + 1;
        }
    }

    const violations = [];
    if (rhus.length !== 2) violations.push(`Expected 2 RHUs, found ${rhus.length}`);
    if (bhs.length !== 26) violations.push(`Expected 26 BHS, found ${bhs.length}`);

    for (const f of overview?.facilitiesSummary || []) {
        const sCount = staffByFac[f.facility_id] || 0;
        const mCount = f._count?.motherEnrollments || 0;
        if (f.type === 'RHU') {
            if (sCount < 5 || sCount > 10) violations.push(`RHU ${f.facility_name} staff=${sCount} outside 5-10`);
            if (mCount < 10 || mCount > 15) violations.push(`RHU ${f.facility_name} mothers=${mCount} outside 10-15`);
        } else if (f.type === 'BHS') {
            if (sCount < 3 || sCount > 5) violations.push(`BHS ${f.facility_name} staff=${sCount} outside 3-5`);
            if (mCount < 5 || mCount > 10) violations.push(`BHS ${f.facility_name} mothers=${mCount} outside 5-10`);
        }
    }

    const rhu1Hub = manifest.facilities.rhu1?.facility_id
        ? await apiCall(`/facility/${manifest.facilities.rhu1.facility_id}/hub`, { token: superToken })
        : null;

    const sampleMother = manifest.mothers[0];
    const motherComposite = sampleMother?.mother_id
        ? await apiCall(`/mother/composite/${sampleMother.mother_id}`, { token: superToken })
        : null;

    const clinicChecks = [];
    const sampleStaffAccounts = [
        manifest.staff.rhu1?.[0],
        manifest.staff.rhu1?.[1],
        manifest.staff.rhu2?.[0],
        manifest.staff['bhs-anayan']?.[0],
        manifest.staff['bhs-palestina']?.[0],
    ].filter(Boolean);

    for (const st of sampleStaffAccounts) {
        const staffLogin = await login(st.email, STAFF_PASSWORD);
        const [activeMothers, facRefs, facAppts] = await Promise.all([
            apiCall('/mother/active', { token: staffLogin.token }),
            apiCall('/referral/getAll', { token: staffLogin.token }),
            apiCall('/appointment/getAll?scope=facility', { token: staffLogin.token }),
        ]);
        clinicChecks.push({
            staffEmail: st.email,
            role: st.role,
            facility: st.facility_key,
            activeMothersVisible: (activeMothers?.result || []).length,
            referralsVisible: (facRefs?.data || []).length,
            appointmentsVisible: (facAppts?.data || facAppts?.result || []).length,
        });
    }

    const forbiddenLegacyNames = [
        'Pili Rural Health Unit 1',
        'Pili Rural Health Unit 2',
        'Barangay Health Station Anayan',
        'RHU - CDSS Clinical Validation Lab',
    ];
    const leakedFacilities = facilities.filter((f) => forbiddenLegacyNames.includes(f.facility_name));
    if (leakedFacilities.length > 0) {
        violations.push(`Isolation leak detected: ${leakedFacilities.map((f) => f.facility_name).join(', ')}`);
    }
    if (reports?.kpis?.totalMothers !== reports?.kpis?.totalPregnancies) {
        violations.push(`Mother/pregnancy mismatch: mothers=${reports?.kpis?.totalMothers}, pregnancies=${reports?.kpis?.totalPregnancies}`);
    }
    if (dbStats?.tableCounts?.facilities !== 28) {
        violations.push(`Expected databaseTableCounts.facilities=28, found ${dbStats?.tableCounts?.facilities}`);
    }

    const summary = {
        totalApiCallsThisRun: requestCounter,
        facilities: { total: facilities.length, rhu: rhus.length, bhs: bhs.length },
        overview: {
            totalFacilities: overview?.totalFacilities,
            totalMothers: overview?.totalMothers,
            activePregnancies: overview?.activePregnancies,
            totalReferrals: overview?.totalReferrals,
        },
        reportsKpis: reports?.kpis,
        deliveryModes: reports?.deliveryModes,
        deliveryPlaces: reports?.deliveryPlaces,
        referralStatus: reports?.referralStatus,
        databaseTableCounts: dbStats?.tableCounts,
        rhu1HubCounts: rhu1Hub?.result?._count || null,
        superAdminMotherCompositeLoaded: Boolean(motherComposite?.result?.mother_id || motherComposite?.mother?.mother_id || motherComposite?.mother_id),
        sampleClinicChecks: clinicChecks,
        totalReferralsFetched: referrals.length,
        isolationLeakCount: leakedFacilities.length,
        violations,
    };

    console.log(JSON.stringify(summary, null, 2));

    if (violations.length > 0) {
        throw new Error(`Verification found ${violations.length} rule violations: ${violations.join('; ')}`);
    }
    console.log('\nALL VERIFICATION CHECKS PASSED!');
}

async function main() {
    if (!SUPERADMIN_EMAIL || !SUPERADMIN_PASSWORD || !STAFF_PASSWORD) {
        throw new Error('Missing required env vars: DEMO_SUPERADMIN_EMAIL, DEMO_SUPERADMIN_PASSWORD, DEMO_STAFF_PASSWORD');
    }

    const argPhase = process.argv.find((a) => a.startsWith('--phase='))?.split('=')[1] || 'all';
    const manifest = loadManifest();

    console.log(`Target API: ${API_BASE}`);
    console.log(`Requested phase: ${argPhase}`);

    const superLogin = await login(SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD);
    const superToken = superLogin.token;
    console.log(`Authenticated as ${SUPERADMIN_EMAIL} (role=${superLogin.user?.role}, isolated=${superLogin.user?.isolated})`);

    if (argPhase === '1' || argPhase === 'all') {
        await runPhase1(manifest, superToken);
    }
    if (argPhase === '2' || argPhase === 'all') {
        await runPhase2(manifest, superToken);
    }

    const needsFacilityAuth = ['3', '4', '5', '6', '7', 'all'].includes(argPhase);
    let facilityAuth = null;
    if (needsFacilityAuth) {
        console.log('\nAuthenticating 28 facility healthcare staff sessions...');
        facilityAuth = await getFacilityStaffTokens(manifest);
    }

    if (argPhase === '3' || argPhase === 'all') {
        await runPhase3(manifest, facilityAuth);
    }
    if (argPhase === '4' || argPhase === 'all') {
        await runPhase4(manifest, facilityAuth);
    }
    if (argPhase === '5' || argPhase === 'all') {
        await runPhase5(manifest, facilityAuth);
    }
    if (argPhase === '6' || argPhase === 'all') {
        await runPhase6(manifest, facilityAuth);
    }
    if (argPhase === '7' || argPhase === 'all') {
        await runPhase7(manifest, facilityAuth);
    }
    if (argPhase === 'verify' || argPhase === 'all') {
        await runVerify(manifest, superToken);
    }

    console.log(`\nDone! Total API requests sent in this execution: ${requestCounter}`);
}

main().catch((err) => {
    console.error('\n[FATAL]', err.message);
    process.exit(1);
});
