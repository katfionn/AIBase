import { Database, LogIn, LogOut, MessageSquare, BrainCircuit, Code, FileText, Settings, GitBranch, Type, Replace } from 'lucide-react';

export const IconMap: Record<string, any> = {
  input: LogIn,
  output: LogOut,
  llm: BrainCircuit,
  prompt: MessageSquare,
  database: Database,
  code: Code,
  document: FileText,
  condition: GitBranch,
  'text-process': Type,
  transform: Replace,
  default: Settings
};
