/** Is this email in the comma-separated owners list (OWNER_EMAILS)? Case and spaces are ignored. */
export function isOwnerEmail(email: string, list: string): boolean {
  const owners = list
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return owners.includes(email.trim().toLowerCase());
}
