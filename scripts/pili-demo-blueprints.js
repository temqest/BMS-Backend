const FACILITIES_BLUEPRINT = [
    {
        key: 'rhu1',
        facility_name: 'Pili RHU I - Main Health Center',
        type: 'RHU',
        barangay: 'San Vicente (Poblacion)',
        address: 'National Highway, San Vicente (Poblacion), Pili, Camarines Sur',
        contact_number: '0917-540-1001',
        email: 'rhu1.main@pili-demo.health.ph',
        parentRhu: null,
        staffRoles: ['Admin', 'Doctor', 'Doctor', 'Nurse', 'Nurse', 'Midwife', 'Midwife', 'HealthWorker'],
        motherCount: 11,
    },
    {
        key: 'rhu2',
        facility_name: 'Pili RHU II - Cadlan Health Center',
        type: 'RHU',
        barangay: 'Cadlan',
        address: 'Capitol Complex Road, Cadlan, Pili, Camarines Sur',
        contact_number: '0917-540-1002',
        email: 'rhu2.cadlan@pili-demo.health.ph',
        parentRhu: null,
        staffRoles: ['Admin', 'Doctor', 'Doctor', 'Nurse', 'Nurse', 'Midwife', 'Midwife'],
        motherCount: 10,
    },
    {
        key: 'bhs-anayan',
        facility_name: 'BHS Anayan',
        type: 'BHS',
        barangay: 'Anayan',
        address: 'Zone 1, Barangay Anayan, Pili, Camarines Sur',
        contact_number: '0918-541-2001',
        email: 'bhs.anayan@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 8,
    },
    {
        key: 'bhs-pawili',
        facility_name: 'BHS Pawili',
        type: 'BHS',
        barangay: 'Pawili',
        address: 'Zone 2, Barangay Pawili, Pili, Camarines Sur',
        contact_number: '0918-541-2002',
        email: 'bhs.pawili@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-sagrada',
        facility_name: 'BHS Sagrada',
        type: 'BHS',
        barangay: 'Sagrada',
        address: 'Zone 1, Barangay Sagrada, Pili, Camarines Sur',
        contact_number: '0918-541-2003',
        email: 'bhs.sagrada@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-bagong-sirang',
        facility_name: 'BHS Bagong Sirang',
        type: 'BHS',
        barangay: 'Bagong Sirang',
        address: 'Zone 3, Barangay Bagong Sirang, Pili, Camarines Sur',
        contact_number: '0918-541-2004',
        email: 'bhs.bagongsirang@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-binanwaanan',
        facility_name: 'BHS Binanwaanan',
        type: 'BHS',
        barangay: 'Binanwaanan',
        address: 'Zone 2, Barangay Binanwaanan, Pili, Camarines Sur',
        contact_number: '0918-541-2005',
        email: 'bhs.binanwaanan@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-binobong',
        facility_name: 'BHS Binobong',
        type: 'BHS',
        barangay: 'Binobong',
        address: 'Zone 1, Barangay Binobong, Pili, Camarines Sur',
        contact_number: '0918-541-2006',
        email: 'bhs.binobong@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-curry',
        facility_name: 'BHS Curry',
        type: 'BHS',
        barangay: 'Curry',
        address: 'Barangay Hall Compound, Curry, Pili, Camarines Sur',
        contact_number: '0918-541-2007',
        email: 'bhs.curry@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-tagbong',
        facility_name: 'BHS Tagbong',
        type: 'BHS',
        barangay: 'Tagbong',
        address: 'Zone 2, Barangay Tagbong, Pili, Camarines Sur',
        contact_number: '0918-541-2008',
        email: 'bhs.tagbong@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-tinangis',
        facility_name: 'BHS Tinangis',
        type: 'BHS',
        barangay: 'Tinangis',
        address: 'Zone 1, Barangay Tinangis, Pili, Camarines Sur',
        contact_number: '0918-541-2009',
        email: 'bhs.tinangis@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-sagurong',
        facility_name: 'BHS Sagurong',
        type: 'BHS',
        barangay: 'Sagurong',
        address: 'Zone 3, Barangay Sagurong, Pili, Camarines Sur',
        contact_number: '0918-541-2010',
        email: 'bhs.sagurong@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-santo-nino',
        facility_name: 'BHS Santo Niño',
        type: 'BHS',
        barangay: 'Santo Niño',
        address: 'Zone 1, Barangay Santo Niño, Pili, Camarines Sur',
        contact_number: '0918-541-2011',
        email: 'bhs.santonino@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-la-purisima',
        facility_name: 'BHS La Purisima',
        type: 'BHS',
        barangay: 'La Purisima',
        address: 'Zone 2, Barangay La Purisima, Pili, Camarines Sur',
        contact_number: '0918-541-2012',
        email: 'bhs.lapurisima@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-new-san-roque',
        facility_name: 'BHS New San Roque',
        type: 'BHS',
        barangay: 'New San Roque',
        address: 'Zone 1, New San Roque, Pili, Camarines Sur',
        contact_number: '0918-541-2013',
        email: 'bhs.newsanroque@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-old-san-roque',
        facility_name: 'BHS Old San Roque (Poblacion)',
        type: 'BHS',
        barangay: 'Old San Roque (Poblacion)',
        address: 'Zone 2, Old San Roque (Poblacion), Pili, Camarines Sur',
        contact_number: '0918-541-2014',
        email: 'bhs.oldsanroque@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-santiago',
        facility_name: 'BHS Santiago (Poblacion)',
        type: 'BHS',
        barangay: 'Santiago (Poblacion)',
        address: 'Zone 1, Santiago (Poblacion), Pili, Camarines Sur',
        contact_number: '0918-541-2015',
        email: 'bhs.santiago@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-san-vicente',
        facility_name: 'BHS San Vicente (Poblacion)',
        type: 'BHS',
        barangay: 'San Vicente (Poblacion)',
        address: 'Poblacion Center, San Vicente, Pili, Camarines Sur',
        contact_number: '0918-541-2016',
        email: 'bhs.sanvicente@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker', 'HealthWorker'],
        motherCount: 8,
    },
    {
        key: 'bhs-san-antonio',
        facility_name: 'BHS San Antonio (Poblacion)',
        type: 'BHS',
        barangay: 'San Antonio (Poblacion)',
        address: 'Zone 1, San Antonio (Poblacion), Pili, Camarines Sur',
        contact_number: '0918-541-2017',
        email: 'bhs.sanantonio@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-san-isidro',
        facility_name: 'BHS San Isidro (Poblacion)',
        type: 'BHS',
        barangay: 'San Isidro (Poblacion)',
        address: 'Zone 2, San Isidro (Poblacion), Pili, Camarines Sur',
        contact_number: '0918-541-2018',
        email: 'bhs.sanisidro@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-san-juan',
        facility_name: 'BHS San Juan (Poblacion)',
        type: 'BHS',
        barangay: 'San Juan (Poblacion)',
        address: 'Zone 3, San Juan (Poblacion), Pili, Camarines Sur',
        contact_number: '0918-541-2019',
        email: 'bhs.sanjuan@pili-demo.health.ph',
        parentRhu: 'rhu1',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-san-agustin',
        facility_name: 'BHS San Agustin',
        type: 'BHS',
        barangay: 'San Agustin',
        address: 'Zone 1, Barangay San Agustin, Pili, Camarines Sur',
        contact_number: '0918-542-3001',
        email: 'bhs.sanagustin@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-san-jose',
        facility_name: 'BHS San Jose',
        type: 'BHS',
        barangay: 'San Jose',
        address: 'Zone 2, Barangay San Jose, Pili, Camarines Sur',
        contact_number: '0918-542-3002',
        email: 'bhs.sanjose@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-cadlan',
        facility_name: 'BHS Cadlan',
        type: 'BHS',
        barangay: 'Cadlan',
        address: 'Zone 4, Barangay Cadlan, Pili, Camarines Sur',
        contact_number: '0918-542-3003',
        email: 'bhs.cadlan@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker', 'HealthWorker'],
        motherCount: 8,
    },
    {
        key: 'bhs-himaao',
        facility_name: 'BHS Himaao',
        type: 'BHS',
        barangay: 'Himaao',
        address: 'Barangay Road, Himaao, Pili, Camarines Sur',
        contact_number: '0918-542-3004',
        email: 'bhs.himaao@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker'],
        motherCount: 7,
    },
    {
        key: 'bhs-caroyroyan',
        facility_name: 'BHS Caroyroyan',
        type: 'BHS',
        barangay: 'Caroyroyan',
        address: 'Zone 1, Barangay Caroyroyan, Pili, Camarines Sur',
        contact_number: '0918-542-3005',
        email: 'bhs.caroyroyan@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-del-rosario',
        facility_name: 'BHS Del Rosario',
        type: 'BHS',
        barangay: 'Del Rosario',
        address: 'Zone 2, Barangay Del Rosario, Pili, Camarines Sur',
        contact_number: '0918-542-3006',
        email: 'bhs.delrosario@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'HealthWorker'],
        motherCount: 6,
    },
    {
        key: 'bhs-palestina',
        facility_name: 'BHS Palestina',
        type: 'BHS',
        barangay: 'Palestina',
        address: 'Zone 2, Barangay Palestina, Pili, Camarines Sur',
        contact_number: '0918-542-3007',
        email: 'bhs.palestina@pili-demo.health.ph',
        parentRhu: 'rhu2',
        staffRoles: ['Admin', 'Midwife', 'Nurse', 'HealthWorker', 'HealthWorker'],
        motherCount: 8,
    },
];

const FEMALE_FIRST_NAMES = [
    'Maria', 'Ana', 'Marites', 'Jocelyn', 'Clarissa', 'Rowena', 'Lourdes', 'Teresita',
    'Evelyn', 'Nelia', 'Carmelita', 'Imelda', 'Rosario', 'Erlinda', 'Gemma', 'Sheryl',
    'Kristine', 'Aileen', 'Michelle', 'Jennifer', 'Catherine', 'Vanessa', 'Angelica', 'Camille',
    'Bianca', 'Patricia', 'Katrina', 'Diane', 'Lovely', 'Rhea', 'Sheila', 'Liza',
    'Grace', 'Joy', 'Faith', 'Hope', 'Cherry', 'Apple', 'Hazel', 'Ivy',
    'Jasmine', 'Karen', 'Mylene', 'Nadine', 'Olivia', 'Paula', 'Queenie', 'Rachel',
    'Sofia', 'Trisha', 'Valerie', 'Wendy', 'Yvette', 'Zenaida', 'Abigail', 'Beatrice',
    'Celine', 'Danica', 'Erika', 'Frances', 'Glenda', 'Hannah', 'Irene', 'Janelle',
    'Kimberly', 'Leah', 'Mae', 'Nicole', 'Precious', 'Riza', 'Samantha', 'Tricia',
    'Arlene', 'Bernadette', 'Corazon', 'Divina', 'Edna', 'Fe', 'Gloria', 'Helen',
    'Jean', 'Lorna', 'Melba', 'Norma', 'Ofelia', 'Perla', 'Remedios', 'Susan',
    'Vilma', 'Wilma', 'Zoraida', 'Aiza', 'Belen', 'Criselda', 'Dolores', 'Estrella',
    'Flor', 'Gina', 'Hilda', 'Josefina', 'Lilibeth', 'Maricel', 'Noemi', 'Pilar',
];

const MALE_FIRST_NAMES = [
    'Jose', 'Juan', 'Mark', 'Carlo', 'Paolo', 'Rafael', 'Miguel', 'Antonio',
    'Danilo', 'Ramon', 'Eduardo', 'Ricardo', 'Fernando', 'Roberto', 'Ernesto', 'Arturo',
    'Aris', 'Dennis', 'Joel', 'Noel', 'Ronald', 'Vincent', 'Christian', 'Kevin',
    'Jerome', 'Patrick', 'Bryan', 'Allan', 'Edwin', 'Gilbert', 'Hector', 'Ivan',
];

const MIDDLE_NAMES = [
    'Santos', 'Reyes', 'Cruz', 'Bautista', 'Ocampo', 'Garcia', 'Mendoza', 'Torres',
    'Tomas', 'Andres', 'Marquez', 'Ramos', 'Aquino', 'Castro', 'Rivera', 'Flores',
    'Navarro', 'Salazar', 'Villanueva', 'Pascual', 'Morales', 'Soriano', 'Alcantara', 'Mercado',
    'Del Rosario', 'De Guzman', 'De Leon', 'Dela Cruz', 'Pangan', 'Dalisay', 'Macaraig', 'Tolentino',
];

const LAST_NAMES = [
    'Abella', 'Agustin', 'Alcantara', 'Alvarez', 'Andal', 'Aquino', 'Arce', 'Arellano',
    'Asuncion', 'Bacolod', 'Balbuena', 'Baltazar', 'Barrameda', 'Bautista', 'Beltran', 'Benitez',
    'Bermudez', 'Bernardo', 'Borja', 'Briones', 'Buenaventura', 'Cabrera', 'Cagayan', 'Calderon',
    'Camacho', 'Campos', 'Canlas', 'Capistrano', 'Carino', 'Castillo', 'Castro', 'Catapang',
    'Cordero', 'Corpuz', 'Cortez', 'Cristobal', 'Cruz', 'Cuevas', 'Dalisay', 'David',
    'De Castro', 'De Guzman', 'De Jesus', 'De Leon', 'Del Mundo', 'Del Rosario', 'Dela Cruz', 'Dela Rosa',
    'Diaz', 'Dimaculangan', 'Dizon', 'Domingo', 'Enriquez', 'Escobar', 'Espinosa', 'Esteban',
    'Evangelista', 'Fajardo', 'Fernandez', 'Ferrer', 'Flores', 'Francisco', 'Gallego', 'Garcia',
    'Gomez', 'Gonzaga', 'Gonzales', 'Guevarra', 'Gutierrez', 'Hernandez', 'Ignacio', 'Ilagan',
    'Imperial', 'Javier', 'Jimenez', 'Lacson', 'Ledesma', 'Legaspi', 'Lim', 'Llaneta',
    'Lopez', 'Lorenzo', 'Lozano', 'Macapagal', 'Macaraig', 'Madrid', 'Magbanua', 'Magsaysay',
    'Maldonado', 'Manalo', 'Mangubat', 'Manlapaz', 'Manuel', 'Marasigan', 'Marcelo', 'Mariano',
    'Marquez', 'Martinez', 'Medina', 'Mendoza', 'Mercado', 'Miranda', 'Molina', 'Montano',
    'Morales', 'Moreno', 'Natividad', 'Navarro', 'Neri', 'Nicolas', 'Nieves', 'Ocampo',
    'Oliva', 'Oliveros', 'Ong', 'Orozco', 'Ortega', 'Padilla', 'Pangan', 'Panganiban',
    'Pascual', 'Peralta', 'Perez', 'Pineda', 'Ponce', 'Quijano', 'Quintana', 'Quintero',
    'Ramos', 'Reyes', 'Rivera', 'Robles', 'Rodriguez', 'Romero', 'Rosales', 'Rosario',
    'Roxas', 'Salazar', 'Salcedo', 'Salvador', 'San Jose', 'San Miguel', 'Sanchez', 'Santiago',
    'Santos', 'Sarmiento', 'Serrano', 'Sevilla', 'Sison', 'Solis', 'Soriano', 'Suarez',
    'Tagle', 'Tan', 'Tanchoco', 'Tejada', 'Tolentino', 'Tomas', 'Torres', 'Trinidad',
    'Tuazon', 'Valdez', 'Valencia', 'Valenzuela', 'Vargas', 'Velasco', 'Ventura', 'Vergara',
    'Vicente', 'Vidal', 'Villa', 'Villafuerte', 'Villamor', 'Villanueva', 'Villar', 'Villarosa',
    'Villegas', 'Yabut', 'Yap', 'Yulo', 'Zamora', 'Zaragosa', 'Zuniga',
];

const BLOOD_TYPES = ['O+', 'O+', 'O+', 'A+', 'A+', 'B+', 'B+', 'AB+', 'O-', 'A-'];
const CIVIL_STATUSES = ['Married', 'Married', 'Married', 'Common-Law', 'Common-Law', 'Single'];
const EXTERNAL_HOSPITALS = [
    'Bicol Medical Center (BMC), Naga City',
    'Camarines Sur Provincial Hospital',
];

const TIME_SLOTS = [
    '08:00 AM', '08:30 AM', '09:00 AM', '09:30 AM', '10:00 AM', '10:30 AM',
    '11:00 AM', '01:00 PM', '01:30 PM', '02:00 PM', '02:30 PM', '03:00 PM', '03:30 PM',
];

function createPrng(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
}

function randInt(rng, min, max) {
    return Math.floor(rng() * (max - min + 1)) + min;
}

function randFloat(rng, min, max, decimals = 1) {
    const val = min + rng() * (max - min);
    return Number(val.toFixed(decimals));
}

function daysAgo(days, hour = 9, minute = 0) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    d.setHours(hour, minute, 0, 0);
    return d;
}

function daysFromNow(days, hour = 9, minute = 0) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    while (d.getDay() === 0 || d.getDay() === 6) {
        d.setDate(d.getDate() + 1);
    }
    d.setHours(hour, minute, 0, 0);
    return d;
}

function dateOnlyIso(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function buildClinicalScenario(rng, archetype, isDelivered, age) {
    const height_cm = randFloat(rng, 148, 166, 1);
    const baseWeight = randFloat(rng, 46, 70, 1);
    const bmi = Number((baseWeight / ((height_cm / 100) ** 2)).toFixed(1));
    const bmi_category = bmi < 18.5 ? 'Underweight' : (bmi < 25 ? 'Normal' : (bmi < 30 ? 'Overweight' : 'Obese'));

    const age_group = age < 20 ? 'Adolescent' : (age >= 35 ? 'Advanced Maternal Age' : 'Adult');

    let gravida = randInt(rng, 1, 3);
    let parity = Math.max(0, gravida - 1);
    let prev_caesarean = false;
    let consecutive_miscarriages = false;
    let stillbirth_history = false;
    let pph_history = false;
    let has_tb = false;
    let has_heart_disease = false;
    let has_diabetes = false;
    let has_asthma = false;
    let has_goiter = false;
    let previous_delivery_history = parity === 0 ? 'Primigravida' : `${parity} Normal Spontaneous Delivery`;
    let co_morbidities = 'None';
    let subScenario = 'routine';

    if (archetype === 'MODERATE') {
        const modKinds = ['stage1_htn', 'anemia', 'gdm', 'asthma_ama', 'grand_multipara', 'edema'];
        subScenario = pick(rng, modKinds);
        if (subScenario === 'gdm') {
            has_diabetes = true;
            co_morbidities = 'Gestational Diabetes Mellitus (diet-controlled)';
        } else if (subScenario === 'asthma_ama') {
            has_asthma = true;
            co_morbidities = 'Mild Intermittent Bronchial Asthma';
        } else if (subScenario === 'grand_multipara') {
            gravida = randInt(rng, 6, 7);
            parity = gravida - 1;
            previous_delivery_history = `${parity} Normal Spontaneous Deliveries`;
        } else if (subScenario === 'anemia') {
            co_morbidities = 'Mild Iron-Deficiency Anemia in Pregnancy';
        }
    } else if (archetype === 'HIGH') {
        const highKinds = ['severe_preeclampsia', 'bp_velocity_surge', 'vaginal_bleeding', 'prior_cs_pph', 'febrile_tachycardia', 'cardiac_high_risk'];
        subScenario = pick(rng, highKinds);
        if (subScenario === 'prior_cs_pph') {
            gravida = Math.max(2, randInt(rng, 2, 4));
            parity = gravida - 1;
            prev_caesarean = true;
            pph_history = true;
            previous_delivery_history = 'Previous Low-Segment Cesarean Section with Postpartum Hemorrhage';
        } else if (subScenario === 'cardiac_high_risk') {
            has_heart_disease = true;
            co_morbidities = 'Rheumatic Heart Disease (NYHA Class II)';
        } else if (subScenario === 'severe_preeclampsia' || subScenario === 'bp_velocity_surge') {
            co_morbidities = 'Pregnancy-Induced Hypertension / Preeclampsia Watch';
        } else if (subScenario === 'vaginal_bleeding') {
            consecutive_miscarriages = rng() < 0.4;
            co_morbidities = 'Suspected Placenta Previa / Antepartum Spotting';
        }
    }

    let lmpDaysAgo;
    let currentAogWeeks;
    if (isDelivered) {
        const deliveredDaysAgo = randInt(rng, 14, 75);
        const termDays = randInt(rng, 266, 282);
        lmpDaysAgo = deliveredDaysAgo + termDays;
        currentAogWeeks = Math.round(termDays / 7);
    } else {
        const triRoll = rng();
        if (triRoll < 0.22) {
            currentAogWeeks = randInt(rng, 9, 13);
        } else if (triRoll < 0.62) {
            currentAogWeeks = randInt(rng, 18, 27);
        } else {
            currentAogWeeks = randInt(rng, 29, 37);
        }
        lmpDaysAgo = currentAogWeeks * 7 + randInt(rng, 0, 5);
    }

    const lmpDate = daysAgo(lmpDaysAgo, 8, 0);
    const eddDate = new Date(lmpDate.getTime() + 280 * 24 * 60 * 60 * 1000);
    const firstVisitAog = Math.min(currentAogWeeks - 2, randInt(rng, 7, 11));
    const regDaysAgo = Math.max(5, lmpDaysAgo - firstVisitAog * 7);
    const regDate = daysAgo(regDaysAgo, 9, 0);

    const visitAogs = [];
    if (currentAogWeeks <= 14) {
        visitAogs.push(Math.max(6, currentAogWeeks - 3), currentAogWeeks);
    } else if (currentAogWeeks <= 27) {
        visitAogs.push(randInt(rng, 8, 11), randInt(rng, 16, 19), currentAogWeeks);
    } else {
        visitAogs.push(
            randInt(rng, 8, 11),
            randInt(rng, 17, 20),
            randInt(rng, 25, 28),
            currentAogWeeks
        );
    }

    const visits = visitAogs.map((aog, idx) => {
        const isLast = idx === visitAogs.length - 1;
        const trimester = aog <= 13 ? 1 : (aog <= 27 ? 2 : 3);
        const visitDaysAgo = isDelivered
            ? Math.max(15, lmpDaysAgo - aog * 7)
            : Math.max(1, lmpDaysAgo - aog * 7);
        const visitDate = daysAgo(visitDaysAgo, randInt(rng, 8, 15), pick(rng, [0, 15, 30, 45]));

        const weightGain = aog <= 12 ? randFloat(rng, 0.5, 1.8, 1) : Number((1.5 + (aog - 12) * 0.42).toFixed(1));
        const weight_kg = Number((baseWeight + weightGain).toFixed(1));

        let bp_systolic = randInt(rng, 108, 124);
        let bp_diastolic = randInt(rng, 68, 80);
        let pulse_rate_bpm = randInt(rng, 72, 88);
        let temperature_celsius = randFloat(rng, 36.4, 37.0, 1);
        let has_vaginal_bleeding = false;
        let has_pallor = false;
        let has_edema = false;
        let has_fever = false;
        let chief_complaint = idx === 0
            ? 'Initial antenatal checkup and baseline prenatal workup'
            : 'Routine scheduled prenatal follow-up; good fetal movement';
        let danger_signs_observed = null;

        if (archetype === 'MODERATE' && isLast) {
            if (subScenario === 'stage1_htn') {
                bp_systolic = randInt(rng, 142, 148);
                bp_diastolic = randInt(rng, 90, 96);
                chief_complaint = 'Mild occipital headache and occasional dizziness';
                danger_signs_observed = 'Mild persistent headache with Stage 1 BP elevation';
            } else if (subScenario === 'anemia') {
                has_pallor = true;
                pulse_rate_bpm = randInt(rng, 96, 104);
                chief_complaint = 'Easy fatigability and mild shortness of breath on exertion';
                danger_signs_observed = 'Conjunctival pallor observed';
            } else if (subScenario === 'edema') {
                has_edema = true;
                bp_systolic = randInt(rng, 134, 142);
                bp_diastolic = randInt(rng, 86, 92);
                chief_complaint = 'Bilateral ankle swelling worsening in the evening';
                danger_signs_observed = 'Grade +2 bipedal pitting edema';
            } else if (subScenario === 'gdm') {
                chief_complaint = 'Follow-up for gestational diabetes glucose monitoring';
            } else if (subScenario === 'asthma_ama') {
                chief_complaint = 'Routine prenatal checkup; occasional mild nocturnal wheezing';
            } else if (subScenario === 'grand_multipara') {
                chief_complaint = 'Routine prenatal checkup; grand multipara counseling';
            }
        } else if (archetype === 'HIGH' && isLast) {
            if (subScenario === 'severe_preeclampsia') {
                bp_systolic = randInt(rng, 162, 174);
                bp_diastolic = randInt(rng, 108, 114);
                pulse_rate_bpm = randInt(rng, 94, 108);
                has_edema = true;
                chief_complaint = 'Severe frontal headache, visual blurring, and epigastric discomfort';
                danger_signs_observed = 'Severe headache with blurring of vision and facial/pedal edema';
            } else if (subScenario === 'bp_velocity_surge') {
                bp_systolic = randInt(rng, 152, 160);
                bp_diastolic = randInt(rng, 98, 104);
                has_edema = true;
                chief_complaint = 'Sudden onset headache and rapid weight gain since last visit';
                danger_signs_observed = 'Acute BP elevation above first-trimester baseline with pedal edema';
            } else if (subScenario === 'vaginal_bleeding') {
                has_vaginal_bleeding = true;
                pulse_rate_bpm = randInt(rng, 102, 114);
                bp_systolic = randInt(rng, 96, 108);
                bp_diastolic = randInt(rng, 60, 68);
                chief_complaint = 'Painless bright red vaginal spotting noted this morning';
                danger_signs_observed = 'Active vaginal bleeding observed on assessment';
            } else if (subScenario === 'febrile_tachycardia') {
                has_fever = true;
                temperature_celsius = randFloat(rng, 38.3, 39.1, 1);
                pulse_rate_bpm = randInt(rng, 116, 126);
                chief_complaint = 'High-grade fever with chills and dysuria for 2 days';
                danger_signs_observed = 'High fever and maternal tachycardia; rule out pyelonephritis';
            } else if (subScenario === 'prior_cs_pph') {
                bp_systolic = randInt(rng, 144, 154);
                bp_diastolic = randInt(rng, 92, 98);
                chief_complaint = 'Mild lower abdominal discomfort near previous cesarean scar';
                danger_signs_observed = 'Prior CS with PPH history and elevated blood pressure';
            } else if (subScenario === 'cardiac_high_risk') {
                pulse_rate_bpm = randInt(rng, 108, 122);
                has_edema = true;
                chief_complaint = 'Exertional dyspnea and palpitations during third trimester';
                danger_signs_observed = 'Known cardiac condition with maternal tachycardia and pedal edema';
            }
        } else if (archetype === 'HIGH' && idx === 0 && subScenario === 'bp_velocity_surge') {
            bp_systolic = randInt(rng, 106, 114);
            bp_diastolic = randInt(rng, 68, 74);
        }

        const fundic_height_cm = aog >= 16
            ? Math.min(42, Math.max(14, Number((aog + randFloat(rng, -1.5, 1.5, 1)).toFixed(1))))
            : null;
        const fetal_heart_tone_bpm = aog >= 12 ? randInt(rng, 128, 156) : null;
        let fetal_presentation = null;
        if (trimester === 3) {
            const presRoll = rng();
            fetal_presentation = presRoll < 0.86 ? 'Cephalic' : (presRoll < 0.96 ? 'Breech' : 'Transverse');
        }

        return {
            visit_date: visitDate.toISOString(),
            trimester,
            visit_number: idx + 1,
            age_of_gestation_weeks: aog,
            weight_kg,
            temperature_celsius,
            pulse_rate_bpm,
            bp_systolic,
            bp_diastolic,
            fundic_height_cm,
            fetal_heart_tone_bpm,
            fetal_presentation,
            chief_complaint,
            danger_signs_observed,
            has_vaginal_bleeding,
            has_pallor,
            has_edema,
            has_fever,
        };
    });

    const prescriptions = [];
    prescriptions.push({
        visitIndex: 0,
        supplement_type: 'Ferrous Sulfate 60mg + Folic Acid 400mcg (IFA)',
        tablets_given_count: 60,
        date_given: visits[0].visit_date,
    });
    if (visits.length >= 2) {
        const lastVisit = visits[visits.length - 1];
        if (archetype === 'HIGH' && (subScenario === 'severe_preeclampsia' || subScenario === 'bp_velocity_surge')) {
            prescriptions.push({
                visitIndex: visits.length - 1,
                supplement_type: 'Methyldopa 250mg (Antihypertensive)',
                tablets_given_count: 30,
                date_given: lastVisit.visit_date,
            });
        } else if (lastVisit.age_of_gestation_weeks >= 20) {
            prescriptions.push({
                visitIndex: visits.length - 1,
                supplement_type: 'Calcium Carbonate 500mg',
                tablets_given_count: 60,
                date_given: lastVisit.visit_date,
            });
        } else {
            prescriptions.push({
                visitIndex: visits.length - 1,
                supplement_type: 'Prenatal Multivitamins with Folic Acid',
                tablets_given_count: 30,
                date_given: lastVisit.visit_date,
            });
        }
    }

    const labs = [];
    const hbValue = subScenario === 'anemia'
        ? `${randFloat(rng, 9.2, 10.1, 1)} g/dL (Mild Anemia)`
        : `${randFloat(rng, 11.4, 13.1, 1)} g/dL (Normal)`;
    labs.push({
        visitIndex: 0,
        screening_type: 'Complete Blood Count (Hemoglobin)',
        result: hbValue,
        date_of_screening: visits[0].visit_date,
        remarks: subScenario === 'anemia'
            ? 'Counsel on iron-rich diet and twice-daily IFA supplementation'
            : 'Within normal maternal reference range',
    });

    if (archetype === 'HIGH' && (subScenario === 'severe_preeclampsia' || subScenario === 'bp_velocity_surge')) {
        labs.push({
            visitIndex: visits.length - 1,
            screening_type: 'Urinalysis (Urine Protein Dipstick)',
            result: subScenario === 'severe_preeclampsia' ? '+3 Proteinuria' : '+2 Proteinuria',
            date_of_screening: visits[visits.length - 1].visit_date,
            remarks: 'Significant proteinuria; urgent obstetric evaluation and referral indicated',
        });
    } else if (subScenario === 'gdm') {
        labs.push({
            visitIndex: visits.length - 1,
            screening_type: '75g Oral Glucose Tolerance Test (OGTT)',
            result: 'FBS 98 mg/dL; 2-hr 164 mg/dL (Elevated)',
            date_of_screening: visits[visits.length - 1].visit_date,
            remarks: 'Gestational diabetes protocol initiated; medical nutrition therapy advised',
        });
    } else if (rng() < 0.45 && visits.length >= 2) {
        const extraLab = pick(rng, [
            {
                screening_type: 'HBsAg (Hepatitis B Surface Antigen)',
                result: 'Non-Reactive',
                remarks: 'Routine antenatal infectious disease screening negative',
            },
            {
                screening_type: 'Syphilis Rapid Test (RPR)',
                result: 'Non-Reactive',
                remarks: 'Routine DOH triple-elimination screening cleared',
            },
            {
                screening_type: 'Urinalysis',
                result: 'Normal; Protein Negative, Glucose Negative',
                remarks: 'No signs of urinary tract infection or proteinuria',
            },
            {
                screening_type: 'Pelvic Ultrasound (Fetal Biometry)',
                result: 'Single live intrauterine pregnancy; normal amniotic fluid index',
                remarks: 'Fetal growth appropriate for gestational age',
            },
        ]);
        labs.push({
            visitIndex: visits.length - 1,
            ...extraLab,
            date_of_screening: visits[visits.length - 1].visit_date,
        });
    }

    let delivery = null;
    if (isDelivered) {
        const deliveredDaysAgo = Math.max(10, lmpDaysAgo - currentAogWeeks * 7);
        const deliveryDate = daysAgo(deliveredDaysAgo, randInt(rng, 2, 22), randInt(rng, 0, 55));
        const isCS = prev_caesarean || archetype === 'HIGH' || rng() < 0.16;
        const mode_of_delivery = isCS ? 'Cesarean Section' : 'Normal Spontaneous Delivery';
        const place_of_delivery = isCS
            ? 'Bicol Medical Center (Hospital)'
            : pick(rng, ['Pili RHU I Birthing Facility', 'Pili RHU II Birthing Facility', 'Bicol Medical Center (Hospital)', 'Accredited Lying-In Clinic']);
        const birth_attendant = isCS ? 'MD' : pick(rng, ['RMW', 'RN', 'MD']);
        const isComplicated = archetype === 'HIGH' && rng() < 0.45;
        const newbornWeight = isComplicated ? randFloat(rng, 2.35, 2.75, 2) : randFloat(rng, 2.75, 3.75, 2);
        const apgar = isComplicated ? randInt(rng, 7, 8) : randInt(rng, 8, 10);
        const pp1Date = new Date(deliveryDate.getTime() + 24 * 60 * 60 * 1000);
        const pp2Date = deliveredDaysAgo >= 12 ? new Date(deliveryDate.getTime() + 7 * 24 * 60 * 60 * 1000) : null;
        const fpMethod = pick(rng, ['Pills', 'DMPA', 'Implant', 'IUD', 'Condom', 'LAM']);

        delivery = {
            delivery_date: deliveryDate.toISOString(),
            place_of_delivery,
            mode_of_delivery,
            birth_attendant,
            maternal_outcome: isComplicated ? 'Complicated' : 'Alive',
            immediate_breastfeeding: !isComplicated || rng() < 0.7,
            duration_of_labor_hours: isCS ? randFloat(rng, 3.5, 11.0, 1) : randFloat(rng, 4.0, 13.5, 1),
            blood_loss_ml: isCS ? randInt(rng, 450, 750) : randInt(rng, 200, 420),
            delivery_complications: isComplicated
                ? 'Mild postpartum hypertension monitored and stabilized prior to discharge'
                : 'None',
            newborns: [
                {
                    sex: rng() < 0.5 ? 'Female' : 'Male',
                    birth_weight_kg: newbornWeight,
                    status_at_birth: 'Alive',
                    apgar_score: apgar,
                },
            ],
            postpartum_visit: {
                visit_timing: 'Within 24-48 Hours',
                visit_date: pp1Date.toISOString(),
                visit_number: 1,
                weight_kg: Number((baseWeight + 4.5).toFixed(1)),
                temperature_celsius: randFloat(rng, 36.5, 37.1, 1),
                pulse_rate_bpm: randInt(rng, 72, 88),
                bp_systolic: isComplicated ? randInt(rng, 134, 142) : randInt(rng, 110, 124),
                bp_diastolic: isComplicated ? randInt(rng, 84, 90) : randInt(rng, 70, 80),
                fundic_height_cm: 16.0,
                chief_complaint: 'Routine 24-hour postpartum assessment; breastfeeding initiated',
                risk_level_assessed: isComplicated ? 'Moderate Risk' : 'Low Risk',
                foul_smelling_discharge: false,
                cord_condition_normal: true,
                vitamin_a_given: true,
                iron_supplement_given: true,
                fp_method_accepted: fpMethod,
                fp_quantity_given: fpMethod === 'Pills' ? 3 : 1,
                fp_follow_up_date: daysFromNow(randInt(rng, 14, 30), 9, 0).toISOString(),
            },
            followUpPostpartum: pp2Date && pp2Date <= new Date()
                ? {
                    visit_timing: '7 Days Postpartum',
                    visit_date: pp2Date.toISOString(),
                    visit_number: 2,
                    weight_kg: Number((baseWeight + 3.2).toFixed(1)),
                    temperature_celsius: randFloat(rng, 36.4, 36.9, 1),
                    pulse_rate_bpm: randInt(rng, 70, 84),
                    bp_systolic: randInt(rng, 108, 122),
                    bp_diastolic: randInt(rng, 68, 78),
                    fundic_height_cm: 12.0,
                    chief_complaint: 'Day 7 postpartum checkup; uterine involution normal, baby latching well',
                    risk_level_assessed: 'Low Risk',
                    foul_smelling_discharge: false,
                    cord_condition_normal: true,
                    vitamin_a_given: false,
                    iron_supplement_given: true,
                    fp_method_accepted: fpMethod,
                    fp_quantity_given: fpMethod === 'Pills' ? 3 : 1,
                }
                : null,
        };
    }

    return {
        archetype,
        subScenario,
        isDelivered,
        pregnancy: {
            date_of_registration: regDate.toISOString(),
            lmp_date: dateOnlyIso(lmpDate),
            edd_date: dateOnlyIso(eddDate),
            gravida,
            parity,
            previous_delivery_history,
            co_morbidities,
            age_group,
            height_cm,
            bmi_1st_trimester: bmi,
            bmi_category,
            pregnancy_status: 'Active',
            deworming_given: currentAogWeeks >= 16 && rng() < 0.75,
            deworming_date: currentAogWeeks >= 16 ? visits[Math.min(1, visits.length - 1)].visit_date : null,
            completed_8anc: false,
            prev_caesarean,
            consecutive_miscarriages,
            stillbirth_history,
            pph_history,
            has_tb,
            has_heart_disease,
            has_diabetes,
            has_asthma,
            has_goiter,
        },
        visits,
        prescriptions,
        labs,
        delivery,
    };
}

module.exports = {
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
    randFloat,
    daysAgo,
    daysFromNow,
    dateOnlyIso,
    buildClinicalScenario,
};
