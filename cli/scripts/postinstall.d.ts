/**
 * Type declarations for cli/scripts/postinstall.js
 */
export declare function applyDefaults(configPath: string, defaultConfigPath: string): Promise<void>;
export declare function applyPowerShellCompletion(
  homedir?: string,
  platform?: string,
): Promise<void>;
