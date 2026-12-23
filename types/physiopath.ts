export type VerificationStatus = "VERIFIED" | "AWAITING_VERIFICATION" | "ARCHIVED";
export type JobStatus = "UPCOMING" | "OPEN" | "CLOSING_SOON" | "CLOSED";

export interface GovtJob {
  id: string;
  designation: string;
  organization: string;
  state: string;
  vacancies: number | null;
  qualification: string;
  salary_min: number | null;
  salary_max: number | null;
  pay_level: string | null;
  last_date: string | null;
  status: JobStatus;
  notification_pdf_url: string | null;
  apply_url: string | null;
  source_url: string | null;
  verification_status: VerificationStatus;
}

export interface MptCollege {
  id: string;
  name: string;
  state: string;
  type: "Government" | "Private";
  total_seats: number | null;
  entrance_exam: string | null;
  tuition_fee: number | null;
  hostel_fee: number | null;
  mess_fee: number | null;
  living_cost_estimate: number | null;
  official_website: string | null;
  academic_session: string | null;
}

export interface QuestionRow {
  id: string;
  question_text: string;
  image_url: string | null;
  options: string[];
  correct_option: string;
  explanation: string | null;
  subject: string;
  topic: string | null;
  source_type: "OFFICIAL_PYQ" | "MEMORY_BASED_PYQ" | "RECONSTRUCTED" | "AI_PRACTICE";
  exam_name: string | null;
  exam_year: number | null;
}
