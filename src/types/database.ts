export type MemberRole = 'husband' | 'wife';
export type TransactionType = 'income' | 'expense' | 'transfer' | 'adjustment';

export interface FamilyMember {
  id: string;
  family_id: string;
  user_id: string;
  member_role: MemberRole;
  joined_at: string;
}

export interface Category {
  id: string;
  family_id: string;
  name: string;
  type: 'income' | 'expense' | 'transfer';
  icon: string;
  color: string;
  is_default: boolean;
  learned_keywords: string[];
}

export interface Transaction {
  id: string;
  family_id: string;
  user_id: string;
  recipient_user_id?: string | null;
  category_id: string;
  type: TransactionType;
  description: string;
  /** BIGINT integer VNĐ — never use floating point */
  amount: number;
  occurred_at: string;
  status: 'confirmed' | 'pending' | 'deleted';
  source_text?: string | null;
  client_request_id?: string | null;
  created_at: string;
  updated_at: string;
}
