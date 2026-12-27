import { z } from 'zod';
import {
  ACCESS_LEVELS,
  ERP_MODULES,
  ROLE_TYPES,
  buildDefaultActionsForLevel,
  buildModuleAccessForPosition,
} from '../constants/roles.js';
import { User } from '../models/User.js';
import { AppError } from '../middleware/error.middleware.js';
import { normalizeWhatsAppPhone } from '../utils/phone.js';
import { recordAudit } from './audit.service.js';

const actionSchema = z.object({
  view: z.boolean(),
  create: z.boolean(),
  edit: z.boolean(),
  delete: z.boolean(),
  approve: z.boolean(),
});

const modulePermSchema = z.object({
  level: z.enum([ACCESS_LEVELS.ADMIN, ACCESS_LEVELS.USER, ACCESS_LEVELS.NONE]),
  actions: actionSchema.optional(),
});

export const adminUpdateUserSchema = z.object({
  position: z.string().trim().min(1).max(80).optional(),
  roleType: z.enum([ROLE_TYPES.SYSTEM_ADMIN, ROLE_TYPES.SYSTEM_USER]).optional(),
  isActive: z.boolean().optional(),
  whatsappNumber: z.string().trim().max(25).optional(),
  preferredLanguage: z.enum(['gu', 'hi', 'en']).optional(),
  voiceAssistantEnabled: z.boolean().optional(),
  applyPositionPreset: z.boolean().optional(),
  moduleAccess: z
    .object({
      sales: modulePermSchema.optional(),
      purchase: modulePermSchema.optional(),
      manufacturing: modulePermSchema.optional(),
      bom: modulePermSchema.optional(),
      product: modulePermSchema.optional(),
      auditLogs: modulePermSchema.optional(),
    })
    .optional(),
  fieldPermissions: z.record(z.any()).optional(),
});

/**
 * List users for System Administrator Dashboard with optional search filter.
 */
export async function listUsers(search = '') {
  const query = {};
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [
      { name: regex },
      { loginId: regex },
      { email: regex },
      { position: regex },
    ];
  }

  const users = await User.find(query).sort({ createdAt: -1 });
  return users.map((u) => u.toSafeObject());
}

export async function getUserById(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }
  return user.toSafeObject();
}

/**
 * System Administrator updates a user's Position, roleType, and access rights.
 * Personal profile fields (Name, Address, Mobile, Email) remain read-only for Admin per mockup rules.
 */
export async function adminUpdateUser(userId, payload, actor = null) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const prevPosition = user.position;
  if (payload.position !== undefined) {
    user.position = payload.position;
    if (payload.applyPositionPreset) {
      user.moduleAccess = buildModuleAccessForPosition(payload.position);
    }
  }

  if (payload.roleType !== undefined) {
    user.roleType = payload.roleType;
  }

  if (payload.isActive !== undefined) {
    user.isActive = payload.isActive;
  }

  if (payload.preferredLanguage !== undefined) {
    user.preferredLanguage = payload.preferredLanguage;
  }

  if (payload.voiceAssistantEnabled !== undefined) {
    user.voiceAssistantEnabled = payload.voiceAssistantEnabled;
  }

  if (payload.whatsappNumber !== undefined) {
    const normalized = normalizeWhatsAppPhone(payload.whatsappNumber);
    if (normalized) {
      const collision = await User.findOne({
        whatsappNumber: normalized,
        _id: { $ne: userId },
      });
      if (collision) {
        throw new AppError('WhatsApp number is already linked to another user', 409);
      }
      user.whatsappNumber = normalized;
    } else {
      user.whatsappNumber = undefined;
    }
  }

  if (payload.moduleAccess) {
    for (const mod of ERP_MODULES) {
      const incoming = payload.moduleAccess[mod];
      if (!incoming) continue;
      user.moduleAccess[mod] = {
        level: incoming.level,
        actions: incoming.actions || buildDefaultActionsForLevel(incoming.level),
      };
    }
  }

  if (payload.fieldPermissions) {
    user.fieldPermissions = {
      ...(user.fieldPermissions || {}),
      ...payload.fieldPermissions,
    };
    user.markModified('fieldPermissions');
  }

  await user.save();
  await recordAudit({
    module: 'Users',
    recordType: 'User',
    recordId: user._id,
    recordReference: user.loginId,
    action: 'Update',
    fieldChanged: payload.position !== undefined && payload.position !== prevPosition ? 'Position' : 'Access Rights',
    oldValue: payload.position !== undefined && payload.position !== prevPosition ? prevPosition : 'Previous matrix',
    newValue: payload.position !== undefined && payload.position !== prevPosition ? user.position : 'Updated permissions',
    actor,
  });
  return user.toSafeObject();
}
