export interface RlsMutationResult {
  plan: number;
  errors: string[];
  summary: {
    deny: { ok: number; notOk: number };
    allow: { ok: number; notOk: number };
  };
}

export function checkRlsMutation(text: string): RlsMutationResult;
