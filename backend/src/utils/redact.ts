/** Removes secret environment values, bearer tokens and database URLs from text written to logs. */
export function redactSecrets(text: string, maxLength = 4000): string {
  let out = text;
  for (const [key, value] of Object.entries(process.env))
    if (value && value.length > 5 && /(KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL)/.test(key)) out = out.split(value).join('[redacted]');
  return out.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').replace(/postgres(?:ql)?:\/\/\S+/gi, '[database URL redacted]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt redacted]').slice(0, maxLength);
}
