export type UserRole = "admin" | "committee" | "member";

export type CommitteeRole =
  | "president"
  | "vice_president"
  | "supervisor_1"
  | "supervisor_2";

export type Frequency = "daily" | "weekly" | "monthly";

export type AuthUser = {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  committeeRole: CommitteeRole | null;
  isTreasurer: boolean;
};

export type JwtPayload = {
  sub: number;
  role: UserRole;
};
