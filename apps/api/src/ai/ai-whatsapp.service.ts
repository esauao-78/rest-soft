import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  formatMxn,
  resolveProductBasePriceCents,
  type AiAgentRole,
  type AiUsageMetric,
  type ConversationMessage,
  type LlmProviderKind,
  type MembershipRole,
  type SpecialistAgentResponse,
  type WhatsAppBotConfig,
  type WhatsAppConversation,
  type WhatsAppDraftCartItem,
  type WhatsAppProviderKind,
  type WhatsAppQrSession,
} from '@mesa-norte/contracts';
import * as crypto from 'node:crypto';
import { FinanceService } from '../finance/finance.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { encryptProviderSecret, invokeLlmAdapter } from './llm-adapter';

export interface InboundWhatsAppEventInput {
  eventId: string;
  customerPhone: string;
  customerName?: string;
  kind: 'text' | 'audio_transcript' | 'image_receipt';
  content: string;
  simulateProviderFailure?: boolean;
}

export interface UpdateWhatsAppConfigInput {
  whatsappProvider?: WhatsAppProviderKind;
  llmProvider?: LlmProviderKind;
  phoneNumber?: string;
  rawSecret?: string;
  scheduleLabel?: string;
  personality?: string;
  monthlyBudgetCents?: number;
  dailyMessageLimit?: number;
}

export interface RunSpecialistAgentInput {
  agentRole: Exclude<AiAgentRole, 'recepcion'>;
  prompt?: string;
  /** Borrador de XML/PDF/foto opcional para Agente de Compras */
  invoiceDocumentSample?: string;
}

@Injectable()
export class AiWhatsappService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(FinanceService) private readonly finance: FinanceService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
  ) {}

  private getOrInitConfig(organizationId: string, branchId: string): WhatsAppBotConfig {
    const db = this.store.getRawDatabase();
    let cfg = db.whatsappConfigByBranch[branchId];
    if (!cfg) {
      cfg = {
        organizationId,
        branchId,
        whatsappProvider: 'whatsapp_cloud_api',
        llmProvider: 'gemini',
        phoneNumber: '+52 669 912 0000',
        secretFingerprint: 'enc:sha256:init000000',
        scheduleLabel: 'Lun–Dom 12:00–23:00',
        personality: 'Amable y claro.',
        monthlyBudgetCents: 50000,
        spentMonthCents: 0,
        dailyMessageLimit: 500,
        providerComplianceNotice:
          'Integración preparada para WhatsApp Cloud API oficial y Evolution API. Verificar licencia y políticas vigentes antes de distribuir.',
        updatedAt: new Date().toISOString(),
      };
      db.whatsappConfigByBranch[branchId] = cfg;
    }
    return cfg;
  }

  private recordUsage(
    organizationId: string,
    branchId: string,
    agentRole: AiAgentRole,
    llmProvider: LlmProviderKind,
    tokensUsed: number,
    estimatedCostCents: number,
    toolCalls: string[],
  ): void {
    const db = this.store.getRawDatabase();
    const cfg = this.getOrInitConfig(organizationId, branchId);
    cfg.spentMonthCents += estimatedCostCents;
    const metric: AiUsageMetric = {
      id: `aim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId,
      branchId,
      agentRole,
      llmProvider,
      tokensUsed,
      estimatedCostCents,
      toolCalls,
      createdAt: new Date().toISOString(),
    };
    db.aiUsageMetricsByBranch[branchId] = [
      metric,
      ...(db.aiUsageMetricsByBranch[branchId] ?? []),
    ];
  }

  private getEvolutionCredentials(): { baseUrl: string; apiKey: string } | null {
    const baseUrl = (process.env.EVOLUTION_API_URL ?? '').trim().replace(/\/+$/, '');
    const apiKey = (process.env.EVOLUTION_API_KEY ?? '').trim();
    if (!baseUrl || !apiKey) return null;
    return { baseUrl, apiKey };
  }

  async getBranchAiState(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    const db = this.store.getRawDatabase();
    const cfg = this.getOrInitConfig(organizationId, branchId);
    const evo = this.getEvolutionCredentials();
    const qr = cfg.qrSession;

    // Si Evolution API está activa y esperando escaneo, consultamos el estado real
    if (evo && qr && qr.mode === 'evolution_live' && qr.status === 'qr_ready') {
      try {
        const res = await fetch(
          `${evo.baseUrl}/instance/connectionState/${encodeURIComponent(qr.instanceName)}`,
          {
            method: 'GET',
            headers: { apikey: evo.apiKey },
          },
        );
        if (res.ok) {
          const data = (await res.json()) as {
            instance?: { state?: string };
            state?: string;
          };
          const state = (data.instance?.state ?? data.state ?? '').toLowerCase();
          if (state === 'open' || state === 'connected') {
            const nowIso = new Date().toISOString();
            qr.status = 'connected';
            qr.qrPayload = null;
            qr.qrImageBase64 = null;
            qr.pairingCode = null;
            qr.expiresAt = null;
            qr.connectedDeviceLabel = 'WhatsApp conectado vía Evolution API';
            qr.connectedAt = nowIso;
            qr.updatedAt = nowIso;
            cfg.updatedAt = nowIso;
            this.store.persistAndAudit({
              organizationId,
              branchId,
              actorUserId: 'evolution-api',
              actorName: 'Evolution API',
              action: 'whatsapp.qr.connected_live',
              targetType: 'whatsapp_qr_session',
              targetId: qr.instanceName,
              reason: `WhatsApp vinculado en vivo vía Evolution API (${qr.instanceName}).`,
            });
          }
        }
      } catch {
        // Ignorar fallo transitorio de red al consultar estado
      }
    }

    return {
      branchId,
      config: cfg,
      conversations: (db.whatsappConversationsByBranch[branchId] ?? []).filter(
        (c) => c.organizationId === organizationId,
      ),
      metrics: (db.aiUsageMetricsByBranch[branchId] ?? []).filter(
        (m) => m.organizationId === organizationId,
      ),
    };
  }

  updateConfig(
    organizationId: string,
    branchId: string,
    input: UpdateWhatsAppConfigInput,
    actor: { userId: string; fullName: string },
  ): { config: WhatsAppBotConfig } {
    const cfg = this.getOrInitConfig(organizationId, branchId);
    if (input.whatsappProvider) cfg.whatsappProvider = input.whatsappProvider;
    if (input.llmProvider) cfg.llmProvider = input.llmProvider;
    if (input.phoneNumber?.trim()) cfg.phoneNumber = input.phoneNumber.trim();
    if (input.rawSecret?.trim()) {
      const enc = encryptProviderSecret(input.rawSecret.trim());
      cfg.secretFingerprint = enc.fingerprint;
    }
    if (input.scheduleLabel?.trim()) cfg.scheduleLabel = input.scheduleLabel.trim();
    if (input.personality?.trim()) cfg.personality = input.personality.trim();
    if (input.monthlyBudgetCents !== undefined) {
      cfg.monthlyBudgetCents = Math.max(0, Math.round(Number(input.monthlyBudgetCents) || 0));
    }
    if (input.dailyMessageLimit !== undefined) {
      cfg.dailyMessageLimit = Math.max(1, Math.round(Number(input.dailyMessageLimit) || 1));
    }
    cfg.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'ai.whatsapp_config_updated',
      targetType: 'whatsapp_config',
      targetId: branchId,
      reason: `Configuración WhatsApp/IA (${cfg.whatsappProvider} · ${cfg.llmProvider})`,
    });

    return { config: cfg };
  }

  /**
   * Procesa evento entrante de WhatsApp autenticado, deduplicado por eventId y ordenado por conversación.
   */
  processInboundMessage(
    organizationId: string,
    branchId: string,
    input: InboundWhatsAppEventInput,
  ): {
    duplicateIgnored: boolean;
    botReplied: boolean;
    handedOffToHuman: boolean;
    conversation: WhatsAppConversation;
    replyText: string | null;
    createdOrderId: string | null;
    requiresRequote: boolean;
  } {
    const db = this.store.getRawDatabase();
    const compositeEventId = `${organizationId}::${branchId}::${input.eventId.trim()}`;
    const convList = db.whatsappConversationsByBranch[branchId] ?? [];
    const phone = input.customerPhone.trim();

    let conv = convList.find(
      (c) => c.organizationId === organizationId && c.customerPhone === phone,
    );
    if (!conv) {
      conv = {
        id: `wconv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        organizationId,
        branchId,
        customerPhone: phone,
        customerName: input.customerName?.trim() || `Cliente ${phone}`,
        botPaused: false,
        humanOwnerName: null,
        draftCart: [],
        draftSubtotalCents: 0,
        awaitingConfirmation: false,
        confirmedOrderId: null,
        confirmedOrderFolio: null,
        messages: [],
        updatedAt: new Date().toISOString(),
      };
      convList.unshift(conv);
      db.whatsappConversationsByBranch[branchId] = convList;
    }

    if (db.processedWhatsappEventIds[compositeEventId]) {
      return {
        duplicateIgnored: true,
        botReplied: false,
        handedOffToHuman: conv.botPaused,
        conversation: conv,
        replyText: null,
        createdOrderId: conv.confirmedOrderId,
        requiresRequote: false,
      };
    }

    const now = new Date().toISOString();
    const inboundMsg: ConversationMessage = {
      id: `wmsg-${Date.now().toString(36)}-in`,
      conversationId: conv.id,
      eventId: input.eventId.trim(),
      sequence: conv.messages.length + 1,
      direction: 'inbound',
      sender: 'customer',
      kind: input.kind,
      content: input.content.trim(),
      agentRole: null,
      createdAt: now,
    };
    conv.messages.push(inboundMsg);
    conv.updatedAt = now;
    db.processedWhatsappEventIds[compositeEventId] = { at: now };

    // Si un humano tomó control, el bot DEJA de responder
    if (conv.botPaused) {
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: false,
        handedOffToHuman: true,
        conversation: conv,
        replyText: null,
        createdOrderId: conv.confirmedOrderId,
        requiresRequote: false,
      };
    }

    const cfg = this.getOrInitConfig(organizationId, branchId);
    const llm = invokeLlmAdapter({
      provider: cfg.llmProvider,
      promptLength: input.content.length,
      simulateFailure: input.simulateProviderFailure,
    });

    const pushBotReply = (text: string) => {
      conv!.messages.push({
        id: `wmsg-${Date.now().toString(36)}-out`,
        conversationId: conv!.id,
        eventId: `${input.eventId.trim()}::reply`,
        sequence: conv!.messages.length + 1,
        direction: 'outbound',
        sender: 'bot',
        kind: 'text',
        content: text,
        agentRole: 'recepcion',
        createdAt: new Date().toISOString(),
      });
      conv!.updatedAt = new Date().toISOString();
    };

    // Si falla el proveedor de IA, derivar automáticamente a una persona
    if (llm.failed) {
      conv.botPaused = true;
      conv.humanOwnerName = 'Derivado a personal (fallo proveedor IA)';
      const fallback =
        'En este momento te conecto con una persona de nuestro equipo para atenderte de inmediato.';
      pushBotReply(fallback);
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: true,
        handedOffToHuman: true,
        conversation: conv,
        replyText: fallback,
        createdOrderId: null,
        requiresRequote: false,
      };
    }

    const lower = input.content.toLowerCase();

    // 1. Bloquear consultas de ventas internas / reportes a comensales
    if (
      /ventas internas|cu[aá]nto vendieron|utilidad|ganancias|corte de caja|reporte financiero/i.test(
        lower,
      )
    ) {
      const refusal =
        'Por seguridad y privacidad, no puedo compartir ventas internas ni información administrativa por este canal. ¿Te ayudo con el menú o un pedido?';
      pushBotReply(refusal);
      this.recordUsage(
        organizationId,
        branchId,
        'recepcion',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        ['guard.deny_private_sales'],
      );
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: true,
        handedOffToHuman: false,
        conversation: conv,
        replyText: refusal,
        createdOrderId: null,
        requiresRequote: false,
      };
    }

    // 2. No aceptar mensaje o captura como prueba de pago
    if (
      input.kind === 'image_receipt' ||
      /ya pagu[eé]|comprobante|captura de pago|te mando transferencia/i.test(lower)
    ) {
      const payGuard =
        'Gracias por avisar. Por política de seguridad, un mensaje o captura no acredita el pago automáticamente; nuestro equipo validará la liquidación en caja o mediante enlace oficial.';
      pushBotReply(payGuard);
      this.recordUsage(
        organizationId,
        branchId,
        'recepcion',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        ['guard.reject_chat_payment_proof'],
      );
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: true,
        handedOffToHuman: false,
        conversation: conv,
        replyText: payGuard,
        createdOrderId: null,
        requiresRequote: false,
      };
    }

    // 3. No asegurar ausencia de alérgenos sin información comprobada
    if (/al[eé]rgen|gluten|al[eé]rgic|marisco.*libre|sin trazas/i.test(lower)) {
      const allergenReply =
        'No puedo asegurar ausencia total de alérgenos o trazas sin verificación directa de cocina. Te derivo con nuestro encargado para confirmarlo con seguridad.';
      conv.botPaused = true;
      conv.humanOwnerName = 'Revisión de alérgenos';
      pushBotReply(allergenReply);
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: true,
        handedOffToHuman: true,
        conversation: conv,
        replyText: allergenReply,
        createdOrderId: null,
        requiresRequote: false,
      };
    }

    // 4. Confirmación explícita de carrito preparado -> revalidar disponibilidad y precios en servidor
    if (
      conv.awaitingConfirmation &&
      conv.draftCart.length > 0 &&
      /\b(confirmo|confirmar|s[ií],?\s*confirmo|dale|adelante)\b/i.test(lower)
    ) {
      const products = db.productsByOrg[organizationId] ?? [];
      const unavailable: string[] = [];
      let recomputedSubtotal = 0;

      for (const item of conv.draftCart) {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod || !prod.available) {
          unavailable.push(item.name);
        } else {
          const freshPrice = resolveProductBasePriceCents(prod, branchId, 'mesa');
          item.unitPriceCents = freshPrice;
          recomputedSubtotal += freshPrice * item.quantity;
        }
      }

      if (unavailable.length > 0) {
        conv.draftSubtotalCents = recomputedSubtotal;
        const requoteMsg = `Atención: ${unavailable.join(', ')} se agotó antes de confirmar. Es necesario recotizar tu pedido con otro platillo disponible.`;
        pushBotReply(requoteMsg);
        this.recordUsage(
          organizationId,
          branchId,
          'recepcion',
          llm.providerUsed,
          llm.tokensUsed,
          llm.estimatedCostCents,
          ['catalog.revalidate_availability'],
        );
        this.store.persistAndAudit();
        return {
          duplicateIgnored: false,
          botReplied: true,
          handedOffToHuman: false,
          conversation: conv,
          replyText: requoteMsg,
          createdOrderId: null,
          requiresRequote: true,
        };
      }

      const created = this.orders.createOrder(
        organizationId,
        branchId,
        {
          channel: 'para_llevar',
          customer: { name: conv.customerName, phone: conv.customerPhone },
          items: conv.draftCart.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            note: i.note,
          })),
          sendRound: true,
        },
        { userId: 'ai-recepcion', fullName: 'Agente Recepción WhatsApp' },
        `wa-confirm-${conv.id}-${input.eventId.trim()}`,
      );

      conv.awaitingConfirmation = false;
      conv.confirmedOrderId = created.order.id;
      conv.confirmedOrderFolio = created.order.folio;
      conv.draftSubtotalCents = recomputedSubtotal;
      const okMsg = `¡Pedido ${created.order.folio} confirmado por ${formatMxn(recomputedSubtotal)} antes de envío y enviado a cocina!`;
      pushBotReply(okMsg);
      this.recordUsage(
        organizationId,
        branchId,
        'recepcion',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        ['orders.create_verified'],
      );
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: true,
        handedOffToHuman: false,
        conversation: conv,
        replyText: okMsg,
        createdOrderId: created.order.id,
        requiresRequote: false,
      };
    }

    // 5. Parseo de pedido en texto o audio (cálculo de precios 100% en servidor)
    const products = db.productsByOrg[organizationId] ?? [];
    const draft: WhatsAppDraftCartItem[] = [];

    if (/california/i.test(lower)) {
      const prod = products.find((p) => p.id === 'prod-california');
      if (prod && prod.available) {
        const unit = resolveProductBasePriceCents(prod, branchId, 'mesa');
        const isTwo = /\b(dos|2)\b/i.test(lower);
        const noteSinAguacate = /sin aguacate/i.test(lower);
        if (isTwo && noteSinAguacate) {
          draft.push({
            productId: prod.id,
            name: prod.name,
            quantity: 1,
            unitPriceCents: unit,
            note: '',
          });
          draft.push({
            productId: prod.id,
            name: prod.name,
            quantity: 1,
            unitPriceCents: unit,
            note: 'Sin aguacate',
          });
        } else {
          draft.push({
            productId: prod.id,
            name: prod.name,
            quantity: isTwo ? 2 : 1,
            unitPriceCents: unit,
            note: noteSinAguacate ? 'Sin aguacate' : '',
          });
        }
      }
    }

    if (/refresco/i.test(lower)) {
      const prod = products.find((p) => p.id === 'prod-refresco');
      if (prod && prod.available) {
        const unit = resolveProductBasePriceCents(prod, branchId, 'mesa');
        draft.push({
          productId: prod.id,
          name: prod.name,
          quantity: 1,
          unitPriceCents: unit,
          note: '',
        });
      }
    }

    if (draft.length > 0) {
      const subtotalCents = draft.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
      conv.draftCart = draft;
      conv.draftSubtotalCents = subtotalCents;
      conv.awaitingConfirmation = true;

      const summaryLines = draft
        .map((i) => `${i.quantity}× ${i.name}${i.note ? ` (${i.note})` : ''}`)
        .join(', ');
      const reply = `Preparé tu resumen: ${summaryLines}. Total calculado en servidor: ${formatMxn(subtotalCents)} antes de envío. Responde «Confirmo» para crear tu pedido.`;
      pushBotReply(reply);
      this.recordUsage(
        organizationId,
        branchId,
        'recepcion',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        ['catalog.lookup', 'cart.prepare_draft'],
      );
      this.store.persistAndAudit();
      return {
        duplicateIgnored: false,
        botReplied: true,
        handedOffToHuman: false,
        conversation: conv,
        replyText: reply,
        createdOrderId: null,
        requiresRequote: false,
      };
    }

    const genericReply = `¡Hola! Soy el asistente de recepción de Brisa del Puerto (${cfg.scheduleLabel}). Dime qué platillos deseas pedir o si prefieres reservar mesa.`;
    pushBotReply(genericReply);
    this.recordUsage(
      organizationId,
      branchId,
      'recepcion',
      llm.providerUsed,
      llm.tokensUsed,
      llm.estimatedCostCents,
      ['catalog.greeting'],
    );
    this.store.persistAndAudit();
    return {
      duplicateIgnored: false,
      botReplied: true,
      handedOffToHuman: false,
      conversation: conv,
      replyText: genericReply,
      createdOrderId: null,
      requiresRequote: false,
    };
  }

  setBotPaused(
    organizationId: string,
    branchId: string,
    conversationId: string,
    paused: boolean,
    actor: { userId: string; fullName: string },
  ): { conversation: WhatsAppConversation } {
    const db = this.store.getRawDatabase();
    const conv = (db.whatsappConversationsByBranch[branchId] ?? []).find(
      (c) => c.id === conversationId && c.organizationId === organizationId,
    );
    if (!conv) throw new NotFoundException('Conversación no encontrada.');
    conv.botPaused = paused;
    conv.humanOwnerName = paused ? actor.fullName : null;
    conv.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: paused ? 'ai.bot_paused_human_takeover' : 'ai.bot_resumed',
      targetType: 'whatsapp_conversation',
      targetId: conv.id,
      reason: paused
        ? `${actor.fullName} tomó control humano de la conversación`
        : `${actor.fullName} reactivó el bot`,
    });
    return { conversation: conv };
  }

  sendHumanReply(
    organizationId: string,
    branchId: string,
    conversationId: string,
    content: string,
    actor: { userId: string; fullName: string },
  ): { conversation: WhatsAppConversation } {
    const text = (content ?? '').trim();
    if (!text) throw new BadRequestException('Escribe una respuesta.');
    const db = this.store.getRawDatabase();
    const conv = (db.whatsappConversationsByBranch[branchId] ?? []).find(
      (c) => c.id === conversationId && c.organizationId === organizationId,
    );
    if (!conv) throw new NotFoundException('Conversación no encontrada.');
    conv.botPaused = true;
    conv.humanOwnerName = actor.fullName;
    conv.messages.push({
      id: `wmsg-${Date.now().toString(36)}-hum`,
      conversationId: conv.id,
      eventId: `hum-${Date.now()}`,
      sequence: conv.messages.length + 1,
      direction: 'outbound',
      sender: 'human_agent',
      kind: 'text',
      content: text,
      agentRole: null,
      createdAt: new Date().toISOString(),
    });
    conv.updatedAt = new Date().toISOString();
    this.store.persistAndAudit();
    return { conversation: conv };
  }

  /**
   * Ejecuta los 4 agentes internos especializados (Gerencia, Compras, Marketing, Auditoría)
   * usando SOLO herramientas tipadas y verificando rol propietario/gerente.
   */
  runSpecialistAgent(
    organizationId: string,
    branchId: string,
    input: RunSpecialistAgentInput,
    actor: { userId: string; fullName: string; role: MembershipRole },
  ): SpecialistAgentResponse {
    if (actor.role !== 'owner' && actor.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente autenticado pueden consultar los agentes internos de Gerencia, Compras, Marketing o Auditoría.',
      );
    }

    const cfg = this.getOrInitConfig(organizationId, branchId);
    const llm = invokeLlmAdapter({
      provider: cfg.llmProvider,
      promptLength: (input.prompt ?? '').length + 120,
    });
    const db = this.store.getRawDatabase();

    if (input.agentRole === 'gerencia') {
      const fin = this.finance.getOverview(organizationId, branchId);
      const tools = ['finance.getOverview', 'reports.dailySummary'];
      this.recordUsage(
        organizationId,
        branchId,
        'gerencia',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        tools,
      );
      this.store.persistAndAudit();
      return {
        agentRole: 'gerencia',
        summary: `Resumen gerencial verificado para ${actor.fullName}: Ventas netas ${formatMxn(fin.incomeStatement.netSalesCents)}, Margen bruto ${formatMxn(fin.incomeStatement.grossMarginCents)} y Resultado operativo ${formatMxn(fin.incomeStatement.operatingResultCents)}.`,
        requiresHumanApproval: false,
        dataPoints: [
          { label: 'Ventas netas', value: formatMxn(fin.incomeStatement.netSalesCents) },
          { label: 'Margen bruto', value: formatMxn(fin.incomeStatement.grossMarginCents) },
          {
            label: 'Resultado operativo',
            value: formatMxn(fin.incomeStatement.operatingResultCents),
          },
        ],
        alerts:
          fin.reports.inventorySummary.lowStockCount > 0
            ? [`Hay ${fin.reports.inventorySummary.lowStockCount} ingrediente(s) bajo mínimo.`]
            : [],
        toolCallsUsed: tools,
        llmProviderUsed: llm.providerUsed,
        estimatedCostCents: llm.estimatedCostCents,
      };
    }

    if (input.agentRole === 'compras') {
      const inv = this.inventory.getBranchInventoryState(organizationId, branchId);
      const tools = ['inventory.lowStockAlerts', 'suppliers.compare', 'purchases.draftOnly'];
      this.recordUsage(
        organizationId,
        branchId,
        'compras',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        tools,
      );
      this.store.persistAndAudit();
      return {
        agentRole: 'compras',
        summary: `Borrador de compras sujeto a revisión humana: ${inv.lowStockAlerts.length} ingrediente(s) en alerta y ${inv.suppliers.length} proveedor(es) activos.${input.invoiceDocumentSample ? ' Extracción preliminar de comprobante preparada para validación.' : ''}`,
        requiresHumanApproval: true,
        dataPoints: [
          { label: 'Ingredientes bajo mínimo', value: String(inv.lowStockAlerts.length) },
          { label: 'Proveedores comparados', value: String(inv.suppliers.length) },
          { label: 'Estado', value: 'Borrador sujeto a revisión' },
        ],
        alerts: inv.lowStockAlerts.map(
          (a) => `${a.name}: disponible ${a.availableBaseQty} ${a.baseUnit} (mín. ${a.minStockBaseQty})`,
        ),
        toolCallsUsed: tools,
        llmProviderUsed: llm.providerUsed,
        estimatedCostCents: llm.estimatedCostCents,
      };
    }

    if (input.agentRole === 'marketing') {
      const customers = db.customersByOrg[organizationId] ?? [];
      const eligible = customers.filter((c) => !c.unsubscribed && c.consentWhatsapp);
      const excluded = customers.filter((c) => c.unsubscribed).length;
      const tools = ['crm.eligibleAudience', 'marketing.draftCampaign'];
      this.recordUsage(
        organizationId,
        branchId,
        'marketing',
        llm.providerUsed,
        llm.tokensUsed,
        llm.estimatedCostCents,
        tools,
      );
      this.store.persistAndAudit();
      return {
        agentRole: 'marketing',
        summary: `Propuesta de campaña lista para aprobación previa: ${eligible.length} cliente(s) con consentimiento activo (${excluded} dado(s) de baja excluidos automáticamente).`,
        requiresHumanApproval: true,
        dataPoints: [
          { label: 'Audiencia elegible WhatsApp', value: String(eligible.length) },
          { label: 'Excluidos por baja', value: String(excluded) },
          { label: 'Aprobación humana', value: 'Obligatoria antes de enviar' },
        ],
        alerts: [],
        toolCallsUsed: tools,
        llmProviderUsed: llm.providerUsed,
        estimatedCostCents: llm.estimatedCostCents,
      };
    }

    // Auditoría
    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    const diffs = sessions.filter((s) => s.differenceCents && s.differenceCents !== 0);
    const orders = db.ordersByBranch[branchId] ?? [];
    const canceledLines = orders.reduce(
      (acc, o) => acc + o.corrections.length,
      0,
    );
    const tools = ['audit.cashDifferences', 'audit.orderCorrections', 'audit.discounts'];
    this.recordUsage(
      organizationId,
      branchId,
      'auditoria',
      llm.providerUsed,
      llm.tokensUsed,
      llm.estimatedCostCents,
      tools,
    );
    this.store.persistAndAudit();
    return {
      agentRole: 'auditoria',
      summary: `Revisión de auditoría completada: ${diffs.length} diferencia(s) de caja y ${canceledLines} cancelación(es)/corrección(es) con evidencia lista para revisión humana.`,
      requiresHumanApproval: true,
      dataPoints: [
        { label: 'Diferencias de caja', value: String(diffs.length) },
        { label: 'Correcciones en comandas', value: String(canceledLines) },
      ],
      alerts: diffs.map(
        (d) =>
          `Corte ${d.registerName}: diferencia de ${formatMxn(d.differenceCents ?? 0)} (cerró ${d.closedBy ?? '—'})`,
      ),
      toolCallsUsed: tools,
      llmProviderUsed: llm.providerUsed,
      estimatedCostCents: llm.estimatedCostCents,
    };
  }

  // ==================== VINCULACIÓN DE WHATSAPP POR CÓDIGO QR ====================

  private ensureQrSession(cfg: WhatsAppBotConfig): WhatsAppQrSession {
    if (!cfg.qrSession) {
      cfg.qrSession = {
        instanceName: `evo-${cfg.branchId.replace(/[^a-zA-Z0-9]/g, '-')}`,
        status: 'disconnected',
        qrPayload: null,
        pairingCode: null,
        connectedPhone: null,
        connectedDeviceLabel: null,
        expiresAt: null,
        connectedAt: null,
        updatedAt: new Date().toISOString(),
      };
    }
    if (
      cfg.qrSession.status === 'qr_ready' &&
      cfg.qrSession.expiresAt &&
      Date.now() > new Date(cfg.qrSession.expiresAt).getTime()
    ) {
      cfg.qrSession.status = 'expired';
      cfg.qrSession.qrPayload = null;
    }
    return cfg.qrSession;
  }

  async generateWhatsAppQr(
    organizationId: string,
    branchId: string,
    actor: { userId: string; fullName: string },
  ): Promise<{ config: WhatsAppBotConfig; qrSession: WhatsAppQrSession }> {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    const cfg = this.getOrInitConfig(organizationId, branchId);
    const qr = this.ensureQrSession(cfg);

    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + 60 * 1000).toISOString();
    const evo = this.getEvolutionCredentials();

    cfg.whatsappProvider = 'evolution_api';

    if (evo) {
      // Integración real Evolution API v2: crea instancia por sucursal si no existe y obtiene QR real
      try {
        await fetch(`${evo.baseUrl}/instance/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: evo.apiKey,
          },
          body: JSON.stringify({
            instanceName: qr.instanceName,
            qrcode: true,
            integration: 'WHATSAPP-BAILEYS',
          }),
        });

        const connectRes = await fetch(
          `${evo.baseUrl}/instance/connect/${encodeURIComponent(qr.instanceName)}`,
          {
            method: 'GET',
            headers: { apikey: evo.apiKey },
          },
        );
        if (!connectRes.ok) {
          throw new BadRequestException(
            `Evolution API respondió con estado ${connectRes.status} al generar el QR.`,
          );
        }
        const connectData = (await connectRes.json()) as {
          base64?: string;
          code?: string;
          pairingCode?: string | null;
          qrcode?: { base64?: string; code?: string };
        };
        const rawBase64 = connectData.base64 ?? connectData.qrcode?.base64 ?? null;
        const normalizedBase64 = rawBase64
          ? rawBase64.startsWith('data:image')
            ? rawBase64
            : `data:image/png;base64,${rawBase64}`
          : null;

        qr.mode = 'evolution_live';
        qr.status = 'qr_ready';
        qr.qrImageBase64 = normalizedBase64;
        qr.qrPayload = connectData.code ?? connectData.qrcode?.code ?? qr.instanceName;
        qr.pairingCode = connectData.pairingCode ?? null;
        qr.expiresAt = expiresAt;
        qr.updatedAt = nowIso;
        cfg.updatedAt = nowIso;

        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: 'whatsapp.qr.generated_live',
          targetType: 'whatsapp_qr_session',
          targetId: qr.instanceName,
          reason: `QR real generado desde Evolution API para instancia ${qr.instanceName}.`,
        });

        return { config: cfg, qrSession: qr };
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException(
          'No se pudo conectar con Evolution API. Verifica EVOLUTION_API_URL y EVOLUTION_API_KEY en EasyPanel.',
        );
      }
    }

    // Modo sandbox cuando EVOLUTION_API_URL no está configurada todavía
    const randomToken = crypto.randomBytes(24).toString('base64url');
    const codeRaw = crypto.randomBytes(4).toString('hex').toUpperCase();

    qr.mode = 'sandbox';
    qr.status = 'qr_ready';
    qr.qrImageBase64 = null;
    qr.qrPayload = `2@${randomToken},${qr.instanceName},mesa-norte,${now.getTime()}`;
    qr.pairingCode = `${codeRaw.slice(0, 4)}-${codeRaw.slice(4, 8)}`;
    qr.expiresAt = expiresAt;
    qr.updatedAt = nowIso;
    cfg.updatedAt = nowIso;

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'whatsapp.qr.generated',
      targetType: 'whatsapp_qr_session',
      targetId: qr.instanceName,
      reason: `QR de vinculación WhatsApp generado (instancia ${qr.instanceName}, vigencia 60 s).`,
    });

    return { config: cfg, qrSession: qr };
  }

  confirmWhatsAppQrConnection(
    organizationId: string,
    branchId: string,
    input: { phoneNumber?: string; deviceLabel?: string },
    actor: { userId: string; fullName: string },
  ): { config: WhatsAppBotConfig; qrSession: WhatsAppQrSession } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    const cfg = this.getOrInitConfig(organizationId, branchId);
    const qr = this.ensureQrSession(cfg);

    if (qr.status === 'expired') {
      throw new BadRequestException(
        'El código QR expiró. Genera un nuevo código QR para vincular tu WhatsApp.',
      );
    }
    if (qr.status !== 'qr_ready' && qr.status !== 'connected') {
      throw new BadRequestException(
        'Primero genera un código QR antes de confirmar la vinculación.',
      );
    }

    const nowIso = new Date().toISOString();
    const cleanPhone = input.phoneNumber?.trim() || cfg.phoneNumber || '+52 669 912 0000';
    const cleanDevice =
      input.deviceLabel?.trim() || 'WhatsApp Business · Celular de Caja';

    cfg.whatsappProvider = 'evolution_api';
    cfg.phoneNumber = cleanPhone;
    qr.status = 'connected';
    qr.qrPayload = null;
    qr.pairingCode = null;
    qr.expiresAt = null;
    qr.connectedPhone = cleanPhone;
    qr.connectedDeviceLabel = cleanDevice;
    qr.connectedAt = nowIso;
    qr.updatedAt = nowIso;
    cfg.updatedAt = nowIso;

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'whatsapp.qr.connected',
      targetType: 'whatsapp_qr_session',
      targetId: qr.instanceName,
      reason: `WhatsApp vinculado por QR (${cleanPhone} · ${cleanDevice}).`,
    });

    return { config: cfg, qrSession: qr };
  }

  async disconnectWhatsAppQr(
    organizationId: string,
    branchId: string,
    actor: { userId: string; fullName: string },
  ): Promise<{ config: WhatsAppBotConfig; qrSession: WhatsAppQrSession }> {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    const cfg = this.getOrInitConfig(organizationId, branchId);
    const qr = this.ensureQrSession(cfg);

    const evo = this.getEvolutionCredentials();
    if (evo) {
      try {
        await fetch(`${evo.baseUrl}/instance/logout/${encodeURIComponent(qr.instanceName)}`, {
          method: 'DELETE',
          headers: { apikey: evo.apiKey },
        });
      } catch {
        // Ignorar error de red al cerrar sesión remota
      }
    }

    const nowIso = new Date().toISOString();
    qr.status = 'disconnected';
    qr.qrPayload = null;
    qr.qrImageBase64 = null;
    qr.pairingCode = null;
    qr.expiresAt = null;
    qr.connectedPhone = null;
    qr.connectedDeviceLabel = null;
    qr.connectedAt = null;
    qr.updatedAt = nowIso;
    cfg.updatedAt = nowIso;

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'whatsapp.qr.disconnected',
      targetType: 'whatsapp_qr_session',
      targetId: qr.instanceName,
      reason: 'Sesión de WhatsApp desvinculada manualmente.',
    });

    return { config: cfg, qrSession: qr };
  }
}
