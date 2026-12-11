const express = require('express');
const router = express.Router();
const {
    createSelfMonitoringLog,
    getMySelfMonitoringLogs,
    getMotherSelfMonitoringLogs,
    updateSelfMonitoringLog,
    deleteSelfMonitoringLog,
} = require('../../controllers/patient/selfMonitoringController');
const { verifyToken, checkUserRole } = require('../../middleware/authMiddleware');

const allRoles = ['SystemAdmin', 'SuperAdmin', 'Admin', 'Doctor', 'HealthWorker', 'Nurse', 'Midwife', 'Staff', 'Mother'];
const motherRoles = ['Mother'];

router.post('/', verifyToken, checkUserRole(motherRoles), createSelfMonitoringLog);
router.get('/me', verifyToken, checkUserRole(motherRoles), getMySelfMonitoringLogs);
router.get('/mother/:mother_id', verifyToken, checkUserRole(allRoles), getMotherSelfMonitoringLogs);
router.put('/:log_id', verifyToken, checkUserRole(motherRoles), updateSelfMonitoringLog);
router.delete('/:log_id', verifyToken, checkUserRole(motherRoles), deleteSelfMonitoringLog);

module.exports = router;
