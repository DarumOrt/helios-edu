// Сгенерировано scripts/api-types.mjs из docs/api/openapi.json — не править руками.
// C# не пишет null в ответы (JsonIgnoreCondition.WhenWritingNull): поле «| null» на деле просто отсутствует.

export type ActivationRequest = {
  token: string | null;
  password: string | null;
};

export type Activity = {
  id: string;
  type: string;
  title: string;
  durationMin?: number | null;
  completed?: boolean | null;
  due?: string;
  description?: string | null;
  maxGrade?: number | null;
  maxAttempts?: number | null;
  src?: string | null;
  pages?: number | null;
};

export type AdaptiveNext = {
  recommendation: RecommendationInfo;
  personal: PersonalMaterials[];
};

export type AdaptiveProgress = {
  progress: number;
  skills: SkillProgress[];
  materials: MaterialProgress;
};

export type AnnouncementInfo = {
  id: string;
  courseId: string;
  title: string;
  body: string;
  authorName: string;
  createdAt: string;
  canDelete: boolean;
};

export type AnswerResult = {
  isCorrect: boolean;
  correct: number | boolean | string;
  skills: SkillChange[];
};

export type AttemptItem = {
  id: string;
  type: string;
  text: string;
  options: string[];
  skillId: string | null;
  order: number;
  hintsCount: number;
  revealedHints?: string[] | null;
  answer?: SavedAnswer | null;
};

export type AttemptResult = {
  score: number;
  max: number;
  percent: number;
};

export type AttemptsSummary = {
  maxAttempts: number | null;
  used: number;
  open: boolean;
  bestPercent: number | null;
  current?: AttemptStart | null;
};

export type AttemptStart = {
  attemptId: string;
  questions: AttemptItem[];
};

export type Audience = {
  userIds: string[] | null;
  cohortIds: string[] | null;
  all?: boolean;
};

export type AudienceInfo = {
  count: number;
};

export type AuditChange = {
  field: string;
  before: string | null;
  after: string | null;
};

export type AuditEntryInfo = {
  id: number;
  at: string;
  actorName: string;
  actorRole: string;
  action: string;
  actionText: string;
  category: string;
  targetType: string;
  targetId: string | null;
  target: string;
  changes: AuditChange[] | null;
};

export type AuditPage = {
  items: AuditEntryInfo[];
  nextCursor: number | null;
};

export type BrandingInfo = {
  subtitle: string | null;
  loginText: string | null;
  footerText: string | null;
  logoVersion: string | null;
  darkLogoVersion: string | null;
  useLogo: boolean | null;
  logoScale: number | null;
  menuLogoScale: number | null;
};

export type CampaignInfo = {
  id: string;
  subject: string;
  createdAt: string;
  status: string;
  total: number;
  sent: number;
  failed: number;
  pending: number;
};

export type CampaignInput = {
  requestId: string;
  audience: Audience;
  subject: string;
  text: string;
  html: string | null;
  confirmAll?: boolean;
};

export type CatalogCohort = {
  id: string;
  name: string;
  year: number | null;
  level: string | null;
  directionCode: string | null;
  direction: string | null;
  profile: string | null;
};

export type CatalogCollectionInfo = {
  id: string;
  name: string;
  facultyCodes: string[];
  courseIds: string[];
};

export type CatalogCourse = {
  id: string;
  code: string;
  title: string;
  description: string;
  cover: string | null;
  coverColor: string | null;
  category: string;
  faculty: string | null;
  academicYear: string | null;
  tutor: CatalogTutor;
  cohorts: CatalogCohort[];
  sections: CatalogSection[];
  accessible: boolean;
  selfEnrollment: boolean;
};

export type CatalogSection = {
  title: string;
  activities: number;
};

export type CatalogTutor = {
  id: string;
  name: string;
};

export type ClassmateInfo = {
  id: string;
  name: string;
  group: string | null;
};

export type CleanupResult = {
  abandoned: number;
  trashed: number;
  restored: number;
  deleted: number;
  orphans: number;
  courses?: number;
  courseItems?: number;
};

export type CohortDirectory = {
  items: DirectoryCohort[];
  total: number;
  page: number;
  pageSize: number;
  faculties: string[];
  years: number[];
};

export type CohortInfo = {
  id: string;
  name: string;
  faculty: string | null;
  memberIds: string[];
  courseIds: string[];
  year: number | null;
  level: string | null;
  directionCode: string | null;
  direction: string | null;
  profile: string | null;
};

export type CourseActivityStat = {
  activityId: string;
  title: string;
  type: string;
  started: number;
  completed: number;
  total: number;
  avgCoverage: number;
  avgTimeSec: number;
};

export type CourseActivityStats = {
  activities: CourseActivityStat[];
};

export type CourseDetail = {
  sections: Section[];
  id: string;
  code: string;
  title: string;
  description: string;
  cover: string | null;
  category: string;
  tutorId: string;
  enrolled: number;
  progress: number | null;
  status: string;
  coverColor: string | null;
  faculty: string | null;
  academicYear: string | null;
};

export type CourseImpact = {
  students: number;
  submissions: number;
  grades: number;
  attempts: number;
};

export type CourseSummary = {
  id: string;
  code: string;
  title: string;
  description: string;
  cover: string | null;
  category: string;
  tutorId: string;
  enrolled: number;
  progress: number | null;
  status: string;
  coverColor: string | null;
  faculty: string | null;
  academicYear: string | null;
};

export type DeletedCourseInfo = {
  id: string;
  code: string;
  title: string;
  tutorId: string;
  deletedAt: string;
  deletedByName: string;
  purgeAt: string;
  impact: CourseImpact;
};

export type DirectoryCohort = {
  id: string;
  name: string;
  faculty: string | null;
  year: number | null;
  students: number;
  courses: number;
};

export type DirectoryUser = {
  id: string;
  name: string;
  email: string;
  tenantId: string;
  role: string | null;
  status: string;
  faculty: string | null;
  group: string | null;
  createdAt: string | null;
  organizerFaculties: string[] | null;
};

export type EnrolledStudent = {
  id: string;
  name: string;
  email: string;
  group: string | null;
  sources: string[];
};

export type EnrollmentInfo = {
  keyEnabled: boolean;
  cohortIds: string[];
  students: EnrolledStudent[];
  excluded: EnrolledStudent[];
};

export type FacultyInfo = {
  code: string;
  name: string;
  archived: boolean;
};

export type GradeItem = {
  itemId: string;
  itemTitle: string;
  grade: number | null;
  max: number;
};

export type GradeRow = {
  userId: string;
  userName: string;
  items: GradeItem[];
  total: number;
};

export type HintResult = {
  level: number;
  text: string;
  hintsLeft: number;
};

export type ImportInput = {
  requestId: string;
  csv: string;
  columns: Record<string, number> | null;
  group: string | null;
  updateExisting?: boolean;
  sendInvitations?: boolean;
};

export type ImportReport = {
  created: number;
  updated: number;
  skipped: number;
  errors: number;
  rows: ImportRow[];
};

export type ImportRow = {
  row: number;
  name: string;
  email: string;
  group: string | null;
  status: string;
  error: string | null;
};

export type JsonElement = unknown;

export type Leaderboard = {
  courseId: string;
  entries: LeaderboardEntry[];
};

export type LeaderboardEntry = {
  rank: number;
  userId: string;
  userName: string;
  group: string;
  score: number;
  materialsCompleted: number;
  materialsTotal: number;
  avgCoverage: number;
  quizAvg: number | null;
  streak: number;
  isCurrentUser: boolean | null;
};

export type LessonStatRow = {
  userId: string;
  userName: string;
  group: string | null;
  coverage: number;
  activeTimeSec: number;
  completed: boolean;
  seeks: number | null;
  pagesViewed: number | null;
  totalPages: number | null;
  lastAt: number | null;
  status: string;
};

export type LessonStats = {
  rows: LessonStatRow[];
  events: TrackingEventInfo[] | null;
};

export type LoginRequest = {
  email: string | null;
  password: string | null;
};

export type MailCheckInput = {
  email: string | null;
};

export type MailCheckResult = {
  state: string;
  message: string;
};

export type MailSettingsInfo = {
  host: string;
  port: number;
  security: string;
  username: string;
  hasPassword: boolean;
  fromEmail: string;
  fromName: string;
  userCreated: boolean;
  invitation: boolean;
  courseAssigned: boolean;
  groupAdded: boolean;
  coursePublished: boolean;
  connectionState: string | null;
  checkedAt: string | null;
};

export type MailSettingsInput = {
  host: string;
  port: number;
  security: string;
  username: string;
  password: string | null;
  fromEmail: string;
  fromName: string;
  userCreated: boolean;
  invitation: boolean;
  courseAssigned: boolean;
  groupAdded: boolean;
  coursePublished: boolean;
};

export type MaterialProgress = {
  done: number;
  total: number;
};

export type MediaRanges = {
  watched: number[][];
  active: number[][];
  positionAt: number;
};

export type MySubmission = {
  submission: SubmissionInfo | null;
};

export type NotificationInfo = {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  link: string | null;
  courseId?: string | null;
  courseTitle?: string | null;
};

export type PairTimeInfo = {
  n: number;
  start: string;
  end: string;
};

export type PasswordChangeRequest = {
  currentPassword: string | null;
  newPassword: string | null;
};

export type PasswordResetResult = {
  user: UserInfo;
  temporaryPassword: string;
};

export type PersonalMaterials = {
  skillId: string;
  activityIds: string[];
};

export type ProgressInfo = {
  sessionId: string;
  userId: string;
  activityId: string;
  activityType: string;
  coverage: number;
  activeTimeSec: number;
  completed: boolean;
  seeks: number | null;
  pauses: number | null;
  maxRate: number | null;
  pagesViewed: number | null;
  totalPages: number | null;
  durationSec: number | null;
  position: number | null;
  ts: number;
  userName: string;
  group: string | null;
  firstAt: number;
  lastAt: number;
  sessions: number;
  media: MediaRanges | null;
};

export type RecipientInfo = {
  email: string;
  status: string;
  attempts: number;
  error: string | null;
};

export type RecommendationInfo = {
  id: string;
  activityId: string | null;
  skillId: string | null;
  reasonCode: string;
  reasonText: string;
};

export type RegisterRequest = {
  name: string | null;
  email: string | null;
  consent: boolean | null;
};

export type RegistrationResult = {
  status: string;
};

export type SavedAnswer = {
  given: number | boolean | string;
  isCorrect: boolean;
  correct: number | boolean | string;
};

export type ScheduleCourse = {
  id: string;
  code: string;
  title: string;
  coverColor: string | null;
};

export type ScheduleInfo = {
  group: string;
  pairs: PairTimeInfo[];
  slots: ScheduleSlotInfo[];
};

export type ScheduleSlotInfo = {
  id: string;
  courseId: string;
  weekday: number;
  pair: number;
  kind: string;
  room: string;
  course: ScheduleCourse | null;
};

export type Section = {
  id: string;
  title: string;
  order?: number;
  activities?: Activity[];
};

export type Selection = {
  role: string | null;
  courseId: string | null;
};

export type SettingsInfo = {
  allowRegistration: boolean;
  announcementsEnabled: boolean;
};

export type SkillChange = {
  skillId: string;
  before: number;
  after: number;
  status: string;
};

export type SkillInfo = {
  id: string;
  courseId: string;
  sectionId: string | null;
  code: string | null;
  title: string;
  description: string | null;
  order: number;
  isAuto: boolean;
  pInit: number;
  pLearn: number;
  pSlip: number;
  pGuess: number;
  prerequisiteIds: string[];
  activityIds: string[];
};

export type SkillProgress = {
  id: string;
  title: string;
  code: string | null;
  pKnown: number;
  status: string;
};

export type StoredFileInfo = {
  id: string;
  kind: string;
  courseId: string;
  fileName: string;
  contentType: string;
  size: number;
  url: string;
};

export type StudentCourseGrades = {
  courseId: string;
  courseTitle: string;
  courseCode: string;
  items: GradeItem[];
  total: number;
};

export type StudentGrades = {
  courses: StudentCourseGrades[];
};

export type SubmissionInfo = {
  id: string;
  assignmentId: string;
  courseId: string;
  userId: string;
  text: string;
  fileName: string | null;
  fileId: string | null;
  status: string;
  grade: number | null;
  feedback: string | null;
  submittedAt: string;
  userName: string;
  group: string | null;
  assignmentTitle: string;
  courseTitle: string;
  maxGrade: number;
};

export type SubmissionList = {
  items: SubmissionInfo[];
};

export type SubmitResult = {
  id: string;
  status: string;
};

export type TrackingAccepted = {
  ok: boolean;
  accepted: number;
};

export type TrackingEventInfo = {
  id: string;
  sessionId: string;
  userId: string;
  activityId: string;
  activityType: string;
  verb: string;
  position: number | null;
  payload: JsonElement | null;
  ts: number;
};

export type TrashItemInfo = {
  id: string;
  kind: string;
  title: string;
  type: string | null;
  sectionTitle: string | null;
  deletedAt: string;
  deletedByName: string;
  purgeAt: string;
};

export type UploadTicket = {
  id: string;
  uploadUrl: string;
  contentType: string;
  expiresAt: string;
};

export type UserDirectory = {
  items: DirectoryUser[];
  total: number;
  page: number;
  pageSize: number;
  pendingCount: number;
  faculties: string[];
  groups: string[];
};

export type UserInfo = {
  id: string;
  name: string;
  email: string;
  role: string;
  tenantId: string;
  faculty: string | null;
  group: string | null;
  status: string;
  mustChangePassword: boolean | null;
  organizerFaculties: string[] | null;
  previewContext?: string | null;
};
