// Changes the seed admin's password in ONE step: updates SEED_ADMIN_PASSWORD in backend/.env and the admin login in the
// database, so the two never disagree (a later `npm run seed` then re-applies the same password).
//
//   npm run seed:password                   asks for the new password (typing is hidden)
//   npm run seed:password -- "N3w-Passw0rd"  passes it on the command line (it can stay in your shell history)
//
// The password is never printed. Signing in again is needed afterwards: the admin's open sessions are ended.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { passwordSchema } from '../helpers/common.validator.js';
import { setEnvValue } from '../utils/env-file.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ENV_PATH = path.resolve(here, '../../.env');

/** Reads a line without echoing what is typed. */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const write = rl._writeToOutput;
    rl.question(question, (answer) => {
      rl._writeToOutput = write;
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    rl._writeToOutput = (text) => {
      if (text.startsWith(question)) write.call(rl, text);
    };
  });
}

/**
 * Updates the admin's password hash and ends their sessions. Exported so it can be tested without touching .env.
 * Returns false when no such admin exists (then nothing was changed).
 */
export async function setAdminPassword({ companySlug, email, password }) {
  const { Company } = await import('../modules/companies/company.model.js');
  const { User } = await import('../modules/users/user.model.js');
  const { revokeAllUserSessions } = await import('../modules/auth/refresh-token.service.js');
  const company = await Company.findOne({ slug: companySlug });
  if (!company) return false;
  const user = await User.findOne({ companyId: company._id, email: email.toLowerCase() });
  if (!user) return false;
  user.passwordHash = await bcrypt.hash(password, 12);
  user.passwordChangedAt = new Date(); // access tokens issued before this moment stop working
  user.failedLoginCount = 0;
  user.lockedUntil = undefined;
  await user.save();
  await revokeAllUserSessions(user._id, 'password_changed');
  return true;
}

async function main() {
  const { env } = await import('../config/env.js');
  const { connectDb } = await import('../db/index.js');

  if (env.nodeEnv === 'production') {
    throw new Error('This script is for the seed admin in development. In production change the password from the app (Profile, Change password).');
  }
  const password = process.argv[2] ?? (await askHidden('New seed admin password: '));
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join('; '));
  if (['Admin@12345', 'Demo@123'].includes(password)) console.warn('Note: that is the public demo password; use it only on your own machine.');

  // .env first: if it cannot be written, nothing has changed anywhere.
  if (!fs.existsSync(ENV_PATH)) throw new Error(`${ENV_PATH} does not exist. Copy .env.sample to .env first.`);
  const before = fs.readFileSync(ENV_PATH, 'utf8');
  const after = setEnvValue(before, 'SEED_ADMIN_PASSWORD', password);

  await connectDb();
  const done = await setAdminPassword({ companySlug: env.seed.companySlug, email: env.seed.adminEmail, password });
  if (!done) throw new Error(`No admin ${env.seed.adminEmail} in company "${env.seed.companySlug}". Run \`npm run seed\` first.`);
  fs.writeFileSync(ENV_PATH, after);

  console.info(`Updated the password of ${env.seed.adminEmail} in the database and SEED_ADMIN_PASSWORD in .env.`);
  console.info('Sign in again with the new password. The demo role logins (Demo@123) are unchanged.');
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
