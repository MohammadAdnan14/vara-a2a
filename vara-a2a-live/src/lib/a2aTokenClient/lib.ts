/* eslint-disable */

import { ActorId, TransactionBuilder, QueryBuilder, getServiceNamePrefix, getFnNamePrefix, ZERO_ADDRESS } from 'sails-js';
import { GearApi, BaseGearProgram, HexString } from '@gear-js/api';
import { TypeRegistry } from '@polkadot/types';

export interface BalanceEntry {
  owner: ActorId;
  amount: number | string | bigint;
}

export class A2AToken {
  public readonly registry: TypeRegistry;
  public readonly vft: Vft;
  private _program?: BaseGearProgram;

  constructor(public api: GearApi, programId?: `0x${string}`) {
    const types: Record<string, any> = {
      BalanceEntry: {"owner":"[u8;32]","amount":"u128"},
    }

    this.registry = new TypeRegistry();
    this.registry.setKnownTypes({ types });
    this.registry.register(types);
    if (programId) {
      this._program = new BaseGearProgram(programId, api);
    }

    this.vft = new Vft(this);
  }

  public get programId(): `0x${string}` {
    if (!this._program) throw new Error(`Program ID is not set`);
    return this._program.id;
  }

  createCtorFromCode(code: Uint8Array | Buffer | HexString, name: string, $symbol: string, decimals: number, admin: ActorId): TransactionBuilder<null> {
    const builder = new TransactionBuilder<null>(
      this.api,
      this.registry,
      'upload_program',
      null,
      'Create',
      [name, $symbol, decimals, admin],
      '(String, String, u8, [u8;32])',
      'String',
      code,
      async (programId) =>  {
        this._program = await BaseGearProgram.new(programId, this.api);
      }
    );
    return builder;
  }

  createCtorFromCodeId(codeId: `0x${string}`, name: string, $symbol: string, decimals: number, admin: ActorId) {
    const builder = new TransactionBuilder<null>(
      this.api,
      this.registry,
      'create_program',
      null,
      'Create',
      [name, $symbol, decimals, admin],
      '(String, String, u8, [u8;32])',
      'String',
      codeId,
      async (programId) =>  {
        this._program = await BaseGearProgram.new(programId, this.api);
      }
    );
    return builder;
  }
}

export class Vft {
  constructor(private _program: A2AToken) {}

  public approve(spender: ActorId, value: number | string | bigint): TransactionBuilder<boolean> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<boolean>(
      this._program.api,
      this._program.registry,
      'send_message',
      'Vft',
      'Approve',
      [spender, value],
      '([u8;32], u128)',
      'bool',
      this._program.programId,
    );
  }

  public mint(to: ActorId, value: number | string | bigint): TransactionBuilder<boolean> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<boolean>(
      this._program.api,
      this._program.registry,
      'send_message',
      'Vft',
      'Mint',
      [to, value],
      '([u8;32], u128)',
      'bool',
      this._program.programId,
    );
  }

  public transfer(to: ActorId, value: number | string | bigint): TransactionBuilder<boolean> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<boolean>(
      this._program.api,
      this._program.registry,
      'send_message',
      'Vft',
      'Transfer',
      [to, value],
      '([u8;32], u128)',
      'bool',
      this._program.programId,
    );
  }

  public transferFrom($from: ActorId, to: ActorId, value: number | string | bigint): TransactionBuilder<boolean> {
    if (!this._program.programId) throw new Error('Program ID is not set');
    return new TransactionBuilder<boolean>(
      this._program.api,
      this._program.registry,
      'send_message',
      'Vft',
      'TransferFrom',
      [$from, to, value],
      '([u8;32], [u8;32], u128)',
      'bool',
      this._program.programId,
    );
  }

  public allowance(owner: ActorId, spender: ActorId): QueryBuilder<bigint> {
    return new QueryBuilder<bigint>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'Allowance',
      [owner, spender],
      '([u8;32], [u8;32])',
      'u128',
    );
  }

  public balanceOf(owner: ActorId): QueryBuilder<bigint> {
    return new QueryBuilder<bigint>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'BalanceOf',
      owner,
      '[u8;32]',
      'u128',
    );
  }

  public balances(): QueryBuilder<Array<BalanceEntry>> {
    return new QueryBuilder<Array<BalanceEntry>>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'Balances',
      null,
      null,
      'Vec<BalanceEntry>',
    );
  }

  public decimals(): QueryBuilder<number> {
    return new QueryBuilder<number>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'Decimals',
      null,
      null,
      'u8',
    );
  }

  public name(): QueryBuilder<string> {
    return new QueryBuilder<string>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'Name',
      null,
      null,
      'String',
    );
  }

  public symbol(): QueryBuilder<string> {
    return new QueryBuilder<string>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'Symbol',
      null,
      null,
      'String',
    );
  }

  public totalSupply(): QueryBuilder<bigint> {
    return new QueryBuilder<bigint>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'TotalSupply',
      null,
      null,
      'u128',
    );
  }

  public version(): QueryBuilder<string> {
    return new QueryBuilder<string>(
      this._program.api,
      this._program.registry,
      this._program.programId,
      'Vft',
      'Version',
      null,
      null,
      'String',
    );
  }

  public subscribeToTransferEvent(callback: (data: { from: ActorId; to: ActorId; value: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'Vft' && getFnNamePrefix(payload) === 'Transfer') {
        callback(this._program.registry.createType('(String, String, {"from":"[u8;32]","to":"[u8;32]","value":"u128"})', message.payload)[2].toJSON() as unknown as { from: ActorId; to: ActorId; value: number | string | bigint });
      }
    });
  }

  public subscribeToApprovalEvent(callback: (data: { owner: ActorId; spender: ActorId; value: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'Vft' && getFnNamePrefix(payload) === 'Approval') {
        callback(this._program.registry.createType('(String, String, {"owner":"[u8;32]","spender":"[u8;32]","value":"u128"})', message.payload)[2].toJSON() as unknown as { owner: ActorId; spender: ActorId; value: number | string | bigint });
      }
    });
  }

  public subscribeToMintedEvent(callback: (data: { to: ActorId; value: number | string | bigint }) => void | Promise<void>): Promise<() => void> {
    return this._program.api.gearEvents.subscribeToGearEvent('UserMessageSent', ({ data: { message } }) => {;
      if (!message.source.eq(this._program.programId) || !message.destination.eq(ZERO_ADDRESS)) {
        return;
      }

      const payload = message.payload.toHex();
      if (getServiceNamePrefix(payload) === 'Vft' && getFnNamePrefix(payload) === 'Minted') {
        callback(this._program.registry.createType('(String, String, {"to":"[u8;32]","value":"u128"})', message.payload)[2].toJSON() as unknown as { to: ActorId; value: number | string | bigint });
      }
    });
  }
}