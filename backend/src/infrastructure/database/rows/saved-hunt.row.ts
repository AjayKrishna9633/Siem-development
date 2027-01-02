export interface ISavedHuntRow {
  id: string;
  owner_id: string;
  owner_name: string;
  name: string;
  conditions: unknown;
  q: string | null;
  range: string;
  shared: boolean;
  created_at: Date;
  updated_at: Date;
}
