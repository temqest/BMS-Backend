require('dotenv').config();
const express = require('express')
const app = express()
const cors = require('cors');
const helmet = require('helmet');
const PORT = process.env.PORT || 6700

app.set('trust proxy', 1);

const authRouter = require('./router/auth/authRouter');
const faciliityRouter = require('./router/facility/facilityRouter');
const motherRouter = require('./router/patient/motherRouter');
const shareRouter = require('./router/patient/shareRouter');
const selfMonitoringRouter = require('./router/patient/selfMonitoringRouter');
const pregnancyRouter = require('./router/clinical/pregnancyRouter');
const prenatalVisitRouter = require('./router/clinical/prenatalVisitRouter');
const supplementRouter = require('./router/clinical/supplementRouter');
const labScreeningRouter = require('./router/clinical/labScreeningRouter');
const deliveryOutcomeRouter = require('./router/clinical/deliveryOutcomeRouter');
const newbornRecordRouter = require('./router/clinical/newbornRecordRouter');
const postpartumVisitRouter = require('./router/clinical/postpartumVisitRouter');
const notificationRouter = require('./router/communications/notificationRouter');
const messageRouter = require('./router/communications/messageRouter');
const auditTrailRouter = require('./router/communications/auditTrailRouter');
const referralRouter = require('./router/facility/referralRouter');
const cdssRouter = require('./router/clinical/cdssRouter');
const appointmentRouter = require('./router/scheduling/appointmentRouter');
const calendarRouter = require('./router/facility/calendarRouter');

const { apiLimiter } = require('./middleware/rateLimmiter');
const { isolatedSuperAdminGuard } = require('./middleware/isolatedSuperAdminMiddleware');

const sendRouter = require('./router/communications/sendRouter');
const userRouter = require('./router/auth/userRouter');
const ehrRouter = require('./router/clinical/ehrRouter');
const syncRouter = require('./router/sync/syncRouter');

const path = require('path');

const compression = require('compression');

const requestLogger = require('./middleware/requestLogger');
const logger = require('./util/logger');

app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: false,
}));

const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

const allowedOrigins = [
    ...envOrigins,
    process.env.FRONTEND_URL,
    process.env.SITE_URL,
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:4173',
    'http://localhost:8081',
    'http://127.0.0.1:5173',
].map((origin) => typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : origin).filter(Boolean);

logger.info('CORS', `Configured allowed origins: ${JSON.stringify(allowedOrigins)}`);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
            allowedOrigins.includes(origin) ||
            process.env.NODE_ENV === 'development' ||
            process.env.NODE_ENV !== 'production'
        ) {
            return callback(null, true);
        }
        logger.warn('CORS', `Blocked origin: "${origin}". Allowed origins: ${JSON.stringify(allowedOrigins)}`);
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
}));

const http = require('http');
const { initSocket, getIO, emitToUser, emitToUsers, emitToFacility, emitToRole, emitGlobal } = require('./services/socketService');

const httpServer = http.createServer(app);
const io = initSocket(httpServer, allowedOrigins);

app.use((req, res, next) => {
    req.io = io;
    req.socketService = {
        getIO,
        emitToUser,
        emitToUsers,
        emitToFacility,
        emitToRole,
        emitGlobal
    };
    next();
});

app.use(compression({ threshold: 1024 }));
app.use(requestLogger);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads'), {
    setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
    }
}));

app.get('/health', (req, res) => {
    res.send("Birth Monitoring System's Backend is working fine")
})

app.get('/api/v1/health', (req, res) => {
    res.send("Birth Monitoring System's Backend is working fine")
})

app.get('/api/v1/health/channels', (req, res) => {
    const { initFirebase } = require('./services/firebaseService');
    const fcmReady = Boolean(initFirebase());
    const smsReady = Boolean(process.env.SEMAPHORE_API_KEY && process.env.SEMAPHORE_API_KEY.trim().length > 0);
    const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim().length > 0);

    res.json({
        status: 'ok',
        channels: {
            fcm: fcmReady ? 'Active' : 'Inactive',
            sms: smsReady ? 'Active' : 'Inactive',
            email: emailReady ? 'Active' : 'Inactive',
        },
    });
})

app.use('/api/v1', apiLimiter);
app.use('/api/v1', isolatedSuperAdminGuard);

app.use('/api/v1/auth', authRouter);

app.use('/api/v1/facility', faciliityRouter);

app.use('/api/v1/mother', motherRouter);
app.use('/api/v1/mother', shareRouter);
app.use('/api/v1/share', shareRouter);
app.use('/api/v1/self-monitoring', selfMonitoringRouter);

app.use('/api/v1/pregnancy', pregnancyRouter);

app.use('/api/v1/prenatal-visit', prenatalVisitRouter);

app.use('/api/v1/supplement', supplementRouter)

app.use('/api/v1/lab-screening', labScreeningRouter)

app.use('/api/v1/ehr', ehrRouter);

app.use('/api/v1/delivery-outcome', deliveryOutcomeRouter)

app.use('/api/v1/newborn-record', newbornRecordRouter)

app.use('/api/v1/postpartum-visit', postpartumVisitRouter)

app.use('/api/v1/notification', notificationRouter)

app.use('/api/v1/message', messageRouter)

app.use('/api/v1/audit-trail', auditTrailRouter)

app.use('/api/v1/referral', referralRouter)

app.use('/api/v1/cdss', cdssRouter)

app.use('/api/v1/appointment', appointmentRouter)
app.use('/api/v1/calendar', calendarRouter)

app.use('/api/v1/sync', syncRouter)

app.use('/api/v1/send', sendRouter)

app.use('/api/v1/user', userRouter)
app.use('/api/users', isolatedSuperAdminGuard, userRouter)
app.use('/api/user', isolatedSuperAdminGuard, userRouter)

app.use((err, req, res, next) => {
    logger.serverError(err, req);
    const isProd = process.env.NODE_ENV === 'production';
    res.status(err.status || 500).json({
        error: "InternalServerError",
        message: isProd
            ? "An unexpected internal server error occurred. Please contact support."
            : (err.message || "An unexpected error occurred.")
    });
});

const { initScheduler } = require('./services/schedulerService');

httpServer.listen(PORT, () => {
    logger.success('STARTUP', `Server running on http://localhost:${PORT}`);
    logger.success('STARTUP', `Socket.IO initialized and listening for connections`);
    initScheduler();
});

