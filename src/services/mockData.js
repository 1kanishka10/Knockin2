/**
 * @typedef {'secretary' | 'guard' | 'resident'} UserRole
 * @typedef {'pending' | 'approved' | 'rejected'} ApprovalStatus
 * @typedef {'houses' | 'general'} VisitType
 * @typedef {'waiting' | 'in' | 'out'} GateStatus
 *
 * @typedef {Object} UserProfile
 * @property {string} id
 * @property {string} name
 * @property {string} phone
 * @property {UserRole} role
 * @property {string | null} societyId
 * @property {string | null} societyName
 * @property {string | null} houseId
 * @property {string | null} flatLabel
 * @property {ApprovalStatus} membershipStatus
 *
 * @typedef {Object} VisitHouse
 * @property {string} houseId
 * @property {string} block
 * @property {string} flat
 * @property {ApprovalStatus} status
 * @property {string | null} respondedBy
 * @property {string | null} respondedAt
 * @property {string | null} note
 *
 * @typedef {Object} Visitor
 * @property {string} id
 * @property {string} name
 * @property {string} phone
 * @property {string} purpose
 * @property {string | null} company
 * @property {string | null} vehicleNumber
 * @property {string | null} photoUrl
 * @property {boolean} isFrequent
 * @property {string} updatedAt
 *
 * @typedef {Object} Visit
 * @property {string} id
 * @property {string} societyId
 * @property {string} visitorId
 * @property {string} visitorName
 * @property {string} visitorPhone
 * @property {string} purpose
 * @property {string | null} company
 * @property {string | null} vehicleNumber
 * @property {VisitType} visitType - 'houses' for multi-house approvals, 'general' when no house is attached.
 * @property {VisitHouse[]} houses - Empty array when visitType === 'general'.
 * @property {GateStatus} gateStatus - Physical gate state independent of per-house approvals.
 * @property {string} createdByGuardId
 * @property {string} createdAt
 * @property {string | null} inAt
 * @property {string | null} outAt
 * @property {string | null} rawTranscript
 */

export const MOCK_SOCIETY = {
  id: 'soc_shanti_001',
  name: 'Shanti Niketan Residency',
  code: 'SHANTI24',
  address: 'Baner Road, Pune 411045',
  totalFlats: 96,
  createdAt: '2026-10-12T08:00:00.000Z',
}

export const MOCK_USERS_BY_ROLE = {
  secretary: {
    id: 'usr_sec_001',
    name: 'Meera Deshmukh',
    phone: '+919820011223',
    role: 'secretary',
    societyId: MOCK_SOCIETY.id,
    societyName: MOCK_SOCIETY.name,
    houseId: 'h_a_101',
    flatLabel: 'A-101',
    membershipStatus: 'approved',
  },
  guard: {
    id: 'usr_grd_001',
    name: 'Vikram Singh',
    phone: '+919820044556',
    role: 'guard',
    societyId: MOCK_SOCIETY.id,
    societyName: MOCK_SOCIETY.name,
    houseId: null,
    flatLabel: null,
    membershipStatus: 'approved',
  },
  resident: {
    id: 'usr_res_001',
    name: 'Ananya Kulkarni',
    phone: '+919820077889',
    role: 'resident',
    societyId: MOCK_SOCIETY.id,
    societyName: MOCK_SOCIETY.name,
    houseId: 'h_a_302',
    flatLabel: 'A-302',
    membershipStatus: 'approved',
  },
}

export const MOCK_JOIN_REQUESTS = [
  {
    id: 'jr_001',
    userId: 'usr_res_014',
    name: 'Rohan Joshi',
    phone: '+919811122334',
    requestedRole: 'resident',
    block: 'A',
    flat: '405',
    status: 'pending',
    requestedAt: '2026-12-28T06:15:00.000Z',
  },
  {
    id: 'jr_002',
    userId: 'usr_res_015',
    name: 'Priya Nair',
    phone: '+919833344556',
    requestedRole: 'resident',
    block: 'B',
    flat: '201',
    status: 'pending',
    requestedAt: '2026-12-28T07:40:00.000Z',
  },
  {
    id: 'jr_003',
    userId: 'usr_grd_009',
    name: 'Suresh Yadav',
    phone: '+919855566778',
    requestedRole: 'guard',
    block: null,
    flat: null,
    status: 'pending',
    requestedAt: '2026-12-28T08:05:00.000Z',
  },
]

export const MOCK_VISITORS = [
  {
    id: 'vis_001',
    name: 'Ramesh Kumar',
    phone: '+919700112233',
    purpose: 'Delivery',
    company: 'Swiggy',
    vehicleNumber: 'MH 12 AB 4821',
    photoUrl: null,
    isFrequent: true,
    updatedAt: '2026-12-28T08:30:00.000Z',
  },
  {
    id: 'vis_002',
    name: 'Sunita Patil',
    phone: '+919700445566',
    purpose: 'Domestic Help',
    company: null,
    vehicleNumber: null,
    photoUrl: null,
    isFrequent: true,
    updatedAt: '2026-12-28T06:00:00.000Z',
  },
  {
    id: 'vis_003',
    name: 'Deepak Verma',
    phone: '+919700778899',
    purpose: 'Water Tanker',
    company: 'Sahyadri Waters',
    vehicleNumber: 'MH 14 CT 9012',
    photoUrl: null,
    isFrequent: false,
    updatedAt: '2026-12-27T14:20:00.000Z',
  },
]

export const MOCK_VISITS = [
  {
    id: 'visit_001',
    societyId: MOCK_SOCIETY.id,
    visitorId: 'vis_001',
    visitorName: 'Ramesh Kumar',
    visitorPhone: '+919700112233',
    purpose: 'Delivery',
    company: 'Swiggy',
    vehicleNumber: 'MH 12 AB 4821',
    visitType: 'houses',
    houses: [
      {
        houseId: 'h_a_302',
        block: 'A',
        flat: '302',
        status: 'pending',
        respondedBy: null,
        respondedAt: null,
        note: null,
      },
      {
        houseId: 'h_b_104',
        block: 'B',
        flat: '104',
        status: 'approved',
        respondedBy: 'usr_res_002',
        respondedAt: '2026-12-28T09:12:00.000Z',
        note: 'Leave parcel at door',
      },
    ],
    gateStatus: 'waiting',
    createdByGuardId: 'usr_grd_001',
    createdAt: '2026-12-28T09:10:00.000Z',
    inAt: null,
    outAt: null,
    rawTranscript: 'Swiggy se Ramesh, A-302 aur B-104 ke liye delivery',
  },
  {
    id: 'visit_002',
    societyId: MOCK_SOCIETY.id,
    visitorId: 'vis_003',
    visitorName: 'Deepak Verma',
    visitorPhone: '+919700778899',
    purpose: 'Water Tanker',
    company: 'Sahyadri Waters',
    vehicleNumber: 'MH 14 CT 9012',
    visitType: 'general',
    houses: [],
    gateStatus: 'in',
    createdByGuardId: 'usr_grd_001',
    createdAt: '2026-12-28T08:00:00.000Z',
    inAt: '2026-12-28T08:02:00.000Z',
    outAt: null,
    rawTranscript: 'Sahyadri water tanker aa gaya, society sump ke liye',
  },
]

const ROLE_STORAGE_KEY = 'knockin_demo_role'

export function getStoredDemoRole() {
  try {
    const saved = window.localStorage.getItem(ROLE_STORAGE_KEY)
    if (saved === 'secretary' || saved === 'guard' || saved === 'resident') {
      return saved
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
  return 'guard'
}

export function setStoredDemoRole(role) {
  try {
    window.localStorage.setItem(ROLE_STORAGE_KEY, role)
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
}
