import {
  checkUserPermissionForIntent,
  getAssistantLogById,
  getPermittedIntents,
  listAssistantLogs,
  resolveErpEntitiesByText,
  resolveWorkerByPhone,
} from '../services/assistantContext.service.js';
import {
  confirmAssistantCommand,
  interpretAssistantCommand,
} from '../services/assistantExecutor.service.js';

export async function getAssistantContextController(req, res, next) {
  try {
    const context = await resolveErpEntitiesByText(req.query.q || '');
    res.json({
      ok: true,
      worker: {
        _id: req.user._id,
        loginId: req.user.loginId,
        name: req.user.name,
        position: req.user.position,
        whatsappNumber: req.user.whatsappNumber || '',
        preferredLanguage: req.user.preferredLanguage || 'gu',
        voiceAssistantEnabled: req.user.voiceAssistantEnabled !== false,
      },
      permittedIntents: getPermittedIntents(req.user),
      context,
    });
  } catch (error) {
    next(error);
  }
}

export async function resolveWorkerController(req, res, next) {
  try {
    const worker = await resolveWorkerByPhone(req.body.phone);
    const permissionCheck = req.body.intent
      ? checkUserPermissionForIntent(worker, req.body.intent)
      : null;

    res.json({
      ok: true,
      worker: worker.toSafeObject(),
      permittedIntents: getPermittedIntents(worker),
      ...(permissionCheck ? { permissionCheck } : {}),
    });
  } catch (error) {
    next(error);
  }
}

export async function listAssistantLogsController(req, res, next) {
  try {
    const result = await listAssistantLogs(
      {
        channel: req.query.channel,
        confirmationState: req.query.confirmationState,
        parsedIntent: req.query.parsedIntent,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
      },
      req.user
    );
    res.json({ ok: true, ...result });
  } catch (error) {
    next(error);
  }
}

export async function getAssistantLogController(req, res, next) {
  try {
    const log = await getAssistantLogById(req.params.id, req.user);
    res.json({ ok: true, log });
  } catch (error) {
    next(error);
  }
}

export async function interpretCommandController(req, res, next) {
  try {
    const result = await interpretAssistantCommand(req.body, req.user);
    res.json({ ok: true, ...result });
  } catch (error) {
    next(error);
  }
}

export async function confirmCommandController(req, res, next) {
  try {
    const result = await confirmAssistantCommand(req.params.id, req.body, req.user);
    res.json({ ok: true, ...result });
  } catch (error) {
    next(error);
  }
}
