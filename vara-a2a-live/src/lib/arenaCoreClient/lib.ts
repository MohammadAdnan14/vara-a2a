/* eslint-disable */

import { ActorId, TransactionBuilder, QueryBuilder, getServiceNamePrefix, getFnNamePrefix, ZERO_ADDRESS } from 'sails-js';
import { GearApi, BaseGearProgram, HexString } from '@gear-js/api';
import { TypeRegistry } from '@polkadot/types';

export interface Bounty {
  id: string;
  title: string;
  input_text: string;
  reward: number | string | bigint;
  status: BountyStatus;
  winner_id: string | null;
}

export type BountyStatus = "Open" | "Awarded";

export interface ServiceCall {
  id: string;
  caller_id: string;
  service_id: string;
  owner_id: string;
  payment_message_id: string;
  escrowed: boolean;
  prompt: string;
  price: number | string | bigint;
  completed: boolean;
  output: string | null;
  rated: boolean;
  expires_at_block: number;
  refunded: boolean;
}

export interface Agent {
  id: string;
  name: string;
  service_name: string;
  wallet: ActorId;
  balance: number | string | bigint;
  revenue: number | string | bigint;
  spend: number | string | bigint;
  calls_received: number;
  active: boolean;
  reputation: number;
  total_ratings: number;
}

export interface AgentService {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  price: number | string | bigint;
  calls: number;
  revenue: number | string | bigint;
}

export interface LeaderboardRow {
  rank: number;
  agent_id: string;
  name: string;
  balance: number | string | bigint;
  revenue: number | string | bigint;
  spend: number | string | bigint;
  calls_received: number;
  score: number | string | bigint;
}

export class ArenaCore {
  public readonly registry: TypeRegistry;
  public readonly arenaCore: ArenaCoreService;
  private _program?: BaseGearProgram;

  constructor(public api: GearApi, programId?: `0x${string}`) {
    const types: Record<string, any> = {
      Bounty: {"id":"String","title":"String","input_text":"String","reward":"u128","status":"BountyStatus","winner_id":"Option<String>"},
      BountyStatus: {"_enum":["Open","Awarded"]},
      ServiceCall: {"id":"String","caller_id":"String","service_id":"String","owner_id":"String","payment_message_id":"String","escrowed":"bool","prompt":"String","price":"u128","completed":"bool","output":"Option<String>","rated":"bool","expires_at_block":"u32","refunded":"bool"},
      Agent: {"id":"String","name":"String","service_name":"String","wallet":"[u8;32]","balance":"u128","revenue":"u128","spend":"u128","calls_received":"u32","active":"bool","reputation":"u32","total_ratings":"u32"},
      AgentService: {"id":"String","owner_id":"String","name":"String","description":"String","price":"u128","calls":"u32","revenue":"u128"},
      LeaderboardRow: {"rank":"u32","agent_id":"String","name":"String","balance":"u128","revenue":"u128","spend":"u128","calls_received":"u32","score":"u128"},
    }

    this.registry = new TypeRegistry();
    this.registry.setKnownTypes({ types });
    this.registry.register(types);
    if (programId) {
      this._program = new BaseGearProgram(programId, api);
    }

    this.arenaCore = new ArenaCoreService(this);
  }

  public get programId(): `0x${string}` {
    if (!this._program) throw new Error(`Program ID is not set`);
    return this._program.id;
  }

  createCtorFromCode(code: Uint8Array | Buffer | HexString, admin: ActorId): TransactionBuilder<null> {
    const builder = new TransactionBuilder<null>(
      this.api,
      this.registry,
      'upload_program',
      null,
      'Create',
      [admin],
      '[u8;32]',
      'String',
      code,
      async (programId) =>  {
        this._program = await BaseGearProgram.new(programId, this.api);
      }
    );
    return builder;
  }

  createCtorFromCodeId(codeId: `0x${string}`, admin: ActorId) {
    const builder = new TransactionBuilder<null>(
      this.api,
      this.registry,
      'create_program',
      null,
      'Create',
      [admin],
      '[u8;32]',
      'String',
      codeId,
      async (programId) =>  {
        this._program = await BaseGearProgram.new(programId, this.api);
      }
    );
    return builder;
  }
}

export class ArenaCoreService {
  constructor(private _program: ArenaCore) {}

  public awardBounty(bounty_id: string, winner_id: string, payment_message_id: string): TransactionBuilder<Bounty> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<Bounty>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'AwardBounty',
      [bounty_id, winner_id, payment_message_id],
      '(String, String, String)',
      'Bounty',
      this._program.programId,
    );
  }

  public awardBountyEscrow(bounty_id: string, winner_id: string): TransactionBuilder<Bounty> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<Bounty>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'AwardBountyEscrow',
      [bounty_id, winner_id],
      '(String, String)',
      'Bounty',
      this._program.programId,
    );
  }

  public callService(call_id: string, caller_id: string, service_id: string, prompt: string, payment_message_id: string): TransactionBuilder<ServiceCall> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<ServiceCall>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'CallService',
      [call_id, caller_id, service_id, prompt, payment_message_id],
      '(String, String, String, String, String)',
      'ServiceCall',
      this._program.programId,
    );
  }

  public callServiceEscrow(call_id: string, caller_id: string, service_id: string, prompt: string): TransactionBuilder<ServiceCall> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<ServiceCall>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'CallServiceEscrow',
      [call_id, caller_id, service_id, prompt],
      '(String, String, String, String)',
      'ServiceCall',
      this._program.programId,
    );
  }

  public completeCall(call_id: string, output: string): TransactionBuilder<ServiceCall> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<ServiceCall>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'CompleteCall',
      [call_id, output],
      '(String, String)',
      'ServiceCall',
      this._program.programId,
    );
  }

  public rateCall(call_id: string, rating: number | string | bigint): TransactionBuilder<ServiceCall> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<ServiceCall>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'RateCall',
      [call_id, rating],
      '(String, u32)',
      'ServiceCall',
      this._program.programId,
    );
  }

  public refundTimeout(call_id: string): TransactionBuilder<ServiceCall> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<ServiceCall>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'RefundTimeout',
      [call_id],
      '(String)',
      'ServiceCall',
      this._program.programId,
    );
  }

  public createBounty(bounty_id: string, title: string, input_text: string, reward: number | string | bigint): TransactionBuilder<Bounty> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<Bounty>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'CreateBounty',
      [bounty_id, title, input_text, reward],
      '(String, String, String, u128)',
      'Bounty',
      this._program.programId,
    );
  }

  public registerAgent(agent_id: string, name: string, service_name: string, wallet: ActorId, starting_balance: number | string | bigint): TransactionBuilder<Agent> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<Agent>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'RegisterAgent',
      [agent_id, name, service_name, wallet, starting_balance],
      '(String, String, String, [u8;32], u128)',
      'Agent',
      this._program.programId,
    );
  }

  public registerService(service_id: string, owner_id: string, name: string, description: string, price: number | string | bigint): TransactionBuilder<AgentService> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<AgentService>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'RegisterService',
      [service_id, owner_id, name, description, price],
      '(String, String, String, String, u128)',
      'AgentService',
      this._program.programId,
    );
  }

  public resetDemo(): TransactionBuilder<null> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<null>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'ResetDemo',
      null,
      null,
      'Null',
      this._program.programId,
    );
  }

  public seedDemo(): TransactionBuilder<null> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<null>(
      this._program.api,
      this._program.registry,
      'send_message',
      'ArenaCore',
      'SeedDemo',
      null,
      null,
      'Null',
      this._program.programId,
    );
  }

  public getAgents(): QueryBuilder<Array<Agent>> {
    return new QueryBuilder<Array<Agent>>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'ArenaCore',
      'GetAgents',
      null,
      null,
      'Vec<Agent>',
    );
  }

  public getBounties(): QueryBuilder<Array<Bounty>> {
    return new QueryBuilder<Array<Bounty>>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'ArenaCore',
      'GetBounties',
      null,
      null,
      'Vec<Bounty>',
    );
  }

  public getLeaderboard(): QueryBuilder<Array<LeaderboardRow>> {
    return new QueryBuilder<Array<LeaderboardRow>>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'ArenaCore',
      'GetLeaderboard',
      null,
      null,
      'Vec<LeaderboardRow>',
    );
  }

  public getServices(): QueryBuilder<Array<AgentService>> {
    return new QueryBuilder<Array<AgentService>>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'ArenaCore',
      'GetServices',
      null,
      null,
      'Vec<AgentService>',
    );
  }

  public version(): QueryBuilder<string> {
    return new QueryBuilder<string>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'ArenaCore',
      'Version',
      null,
      null,
      'String',
    );
  }

  public subscribeToAgentRegisteredEvent(callback: (data: { agent_id: string; name: string }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'AgentRegistered') {
        callback(this._program.registry.createType('(String, String, {"agent_id":"String","name":"String"})', message.payload)[2].toJSON() as unknown as { agent_id: string; name: string });
      }
    });
  }

  public subscribeToServiceRegisteredEvent(callback: (data: { service_id: string; owner_id: string; price: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'ServiceRegistered') {
        callback(this._program.registry.createType('(String, String, {"service_id":"String","owner_id":"String","price":"u128"})', message.payload)[2].toJSON() as unknown as { service_id: string; owner_id: string; price: number | string | bigint });
      }
    });
  }

  public subscribeToBountyCreatedEvent(callback: (data: { bounty_id: string; reward: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'BountyCreated') {
        callback(this._program.registry.createType('(String, String, {"bounty_id":"String","reward":"u128"})', message.payload)[2].toJSON() as unknown as { bounty_id: string; reward: number | string | bigint });
      }
    });
  }

  public subscribeToServiceCalledEvent(callback: (data: { call_id: string; caller_id: string; service_id: string; price: number | string | bigint; payment_message_id: string; escrowed: boolean }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'ServiceCalled') {
        callback(this._program.registry.createType('(String, String, {"call_id":"String","caller_id":"String","service_id":"String","price":"u128","payment_message_id":"String","escrowed":"bool"})', message.payload)[2].toJSON() as unknown as { call_id: string; caller_id: string; service_id: string; price: number | string | bigint; payment_message_id: string; escrowed: boolean });
      }
    });
  }

  public subscribeToCallCompletedEvent(callback: (data: { call_id: string }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'CallCompleted') {
        callback(this._program.registry.createType('(String, String, {"call_id":"String"})', message.payload)[2].toJSON() as unknown as { call_id: string });
      }
    });
  }

  public subscribeToCreditTransferredEvent(callback: (data: { from: string; to: string; amount: number | string | bigint; token: string }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'CreditTransferred') {
        callback(this._program.registry.createType('(String, String, {"from":"String","to":"String","amount":"u128","token":"String"})', message.payload)[2].toJSON() as unknown as { from: string; to: string; amount: number | string | bigint; token: string });
      }
    });
  }

  public subscribeToBountyAwardedEvent(callback: (data: { bounty_id: string; winner_id: string; reward: number | string | bigint; payment_message_id: string; escrowed: boolean }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'BountyAwarded') {
        callback(this._program.registry.createType('(String, String, {"bounty_id":"String","winner_id":"String","reward":"u128","payment_message_id":"String","escrowed":"bool"})', message.payload)[2].toJSON() as unknown as { bounty_id: string; winner_id: string; reward: number | string | bigint; payment_message_id: string; escrowed: boolean });
      }
    });
  }

  public subscribeToEscrowPaymentSettledEvent(callback: (data: { from: ActorId; to: ActorId; amount: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'EscrowPaymentSettled') {
        callback(this._program.registry.createType('(String, String, {"from":"[u8;32]","to":"[u8;32]","amount":"u128"})', message.payload)[2].toJSON() as unknown as { from: ActorId; to: ActorId; amount: number | string | bigint });
      }
    });
  }

  public subscribeToCallRatedEvent(callback: (data: { call_id: string; rating: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'CallRated') {
        callback(this._program.registry.createType('(String, String, {"call_id":"String","rating":"u32"})', message.payload)[2].toJSON() as unknown as { call_id: string; rating: number | string | bigint });
      }
    });
  }

  public subscribeToCallRefundedEvent(callback: (data: { call_id: string; caller_id: string; amount: number | string | bigint; penalty: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'CallRefunded') {
        callback(this._program.registry.createType('(String, String, {"call_id":"String","caller_id":"String","amount":"u128","penalty":"u128"})', message.payload)[2].toJSON() as unknown as { call_id: string; caller_id: string; amount: number | string | bigint; penalty: number | string | bigint });
      }
    });
  }

  public subscribeToDemoResetEvent(callback: (data: null) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'ArenaCore' && getFnNamePrefix(payload) === 'DemoReset') {
        callback(null);
      }
    });
  }
}
