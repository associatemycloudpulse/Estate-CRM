// One row per company and provider. Non-secret settings live in `config`; tokens and app secrets are
// stored only inside `credentialsEnc` (encrypted, see utils/secrets.js) and are never returned by the API.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const PROVIDERS = ['whatsapp', 'email', 'meta_leads', 'google_leads'];
export const INTEGRATION_STATUSES = ['disconnected', 'connected', 'error'];

const integrationSchema = new mongoose.Schema(
  {
    companyId: { type: ObjectId, ref: 'Company', required: true },
    provider: { type: String, enum: PROVIDERS, required: true },
    status: { type: String, enum: INTEGRATION_STATUSES, default: 'disconnected', required: true },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    credentialsEnc: { type: String },
    // Goes into the webhook URL so an incoming call can be matched to a company without a login.
    // It is an identifier, not a secret: the signature / key check is what authenticates the call.
    webhookKey: { type: String, required: true },
    // Echoed back during Meta's webhook subscription handshake (hub.verify_token).
    verifyToken: { type: String, required: true },
    connectedAt: Date,
    lastTestedAt: Date,
    lastError: { type: String, maxlength: 300 },
    // What the last successful connection test learned about the account (WhatsApp number and name, email domains). Not secret.
    info: { type: mongoose.Schema.Types.Mixed },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true, minimize: false },
);

integrationSchema.index({ companyId: 1, provider: 1 }, { unique: true });
integrationSchema.index({ webhookKey: 1 }, { unique: true });

export const Integration = mongoose.model('Integration', integrationSchema);

/** The provider settings of a company (this is the ProviderConfiguration of the requirements). */
export const ProviderConfiguration = Integration;
