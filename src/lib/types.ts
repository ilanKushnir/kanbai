export type AgentLite = { id: string; name: string; color: string; kind: string };

export type AgentFull = {
  id: string;
  name: string;
  kind: string;
  color: string;
  status: string; // active | disabled
  /** Owning user — caps the agent's board access to that user's boards. Null = workspace-wide. */
  ownerUserId: string | null;
  apiKeyPrefix: string | null;
  apiKeyLast4: string | null;
  hasKey: boolean;
  scopes: string[];
  lastSeenAt: string | null;
  createdAt: string;
};
