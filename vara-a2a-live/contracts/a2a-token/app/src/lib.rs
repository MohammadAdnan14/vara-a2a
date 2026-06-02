#![no_std]

use sails_rs::{
    cell::RefCell,
    gstd::msg,
    prelude::*,
};

const VERSION: &str = "a2a-token/0.1.0";

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct BalanceEntry {
    pub owner: ActorId,
    pub amount: u128,
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct AllowanceEntry {
    pub owner: ActorId,
    pub spender: ActorId,
    pub amount: u128,
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct TokenState {
    pub admin: ActorId,
    pub name: String,
    pub symbol: String,
    pub decimals: u8,
    pub total_supply: u128,
    pub balances: Vec<BalanceEntry>,
    pub allowances: Vec<AllowanceEntry>,
}

#[sails_rs::event]
#[derive(Clone, Debug, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub enum TokenEvent {
    Transfer {
        from: ActorId,
        to: ActorId,
        value: u128,
    },
    Approval {
        owner: ActorId,
        spender: ActorId,
        value: u128,
    },
    Minted {
        to: ActorId,
        value: u128,
    },
}

pub struct Vft<'a> {
    state: &'a RefCell<TokenState>,
}

impl<'a> Vft<'a> {
    pub fn new(state: &'a RefCell<TokenState>) -> Self {
        Self { state }
    }

    fn balance_index(state: &TokenState, owner: ActorId) -> Option<usize> {
        state.balances.iter().position(|entry| entry.owner == owner)
    }

    fn allowance_index(state: &TokenState, owner: ActorId, spender: ActorId) -> Option<usize> {
        state
            .allowances
            .iter()
            .position(|entry| entry.owner == owner && entry.spender == spender)
    }

    fn balance_of_state(state: &TokenState, owner: ActorId) -> u128 {
        Self::balance_index(state, owner)
            .map(|index| state.balances[index].amount)
            .unwrap_or(0)
    }

    fn add_balance(state: &mut TokenState, owner: ActorId, amount: u128) {
        if amount == 0 {
            return;
        }

        match Self::balance_index(state, owner) {
            Some(index) => state.balances[index].amount += amount,
            None => state.balances.push(BalanceEntry { owner, amount }),
        }
    }

    fn sub_balance(state: &mut TokenState, owner: ActorId, amount: u128) {
        if amount == 0 {
            return;
        }

        let index = Self::balance_index(state, owner).expect("insufficient balance");
        assert!(state.balances[index].amount >= amount, "insufficient balance");
        state.balances[index].amount -= amount;
    }

    fn set_allowance(state: &mut TokenState, owner: ActorId, spender: ActorId, amount: u128) {
        match Self::allowance_index(state, owner, spender) {
            Some(index) => state.allowances[index].amount = amount,
            None => state.allowances.push(AllowanceEntry {
                owner,
                spender,
                amount,
            }),
        }
    }

    fn spend_allowance(state: &mut TokenState, owner: ActorId, spender: ActorId, amount: u128) {
        let index = Self::allowance_index(state, owner, spender).expect("allowance not found");
        assert!(state.allowances[index].amount >= amount, "allowance too low");
        state.allowances[index].amount -= amount;
    }
}

#[sails_rs::service(events = TokenEvent)]
impl Vft<'_> {
    #[export(route = "version")]
    pub fn version(&self) -> String {
        VERSION.into()
    }

    #[export(route = "name")]
    pub fn name(&self) -> String {
        self.state.borrow().name.clone()
    }

    #[export(route = "symbol")]
    pub fn symbol(&self) -> String {
        self.state.borrow().symbol.clone()
    }

    #[export(route = "decimals")]
    pub fn decimals(&self) -> u8 {
        self.state.borrow().decimals
    }

    #[export(route = "total_supply")]
    pub fn total_supply(&self) -> u128 {
        self.state.borrow().total_supply
    }

    #[export(route = "balance_of")]
    pub fn balance_of(&self, owner: ActorId) -> u128 {
        Vft::balance_of_state(&self.state.borrow(), owner)
    }

    #[export(route = "allowance")]
    pub fn allowance(&self, owner: ActorId, spender: ActorId) -> u128 {
        let state = self.state.borrow();
        Vft::allowance_index(&state, owner, spender)
            .map(|index| state.allowances[index].amount)
            .unwrap_or(0)
    }

    #[export(route = "balances")]
    pub fn balances(&self) -> Vec<BalanceEntry> {
        self.state.borrow().balances.clone()
    }

    #[export(route = "transfer")]
    pub fn transfer(&mut self, to: ActorId, value: u128) -> bool {
        let from = msg::source();
        assert!(to != ActorId::zero(), "zero recipient");

        let mut state = self.state.borrow_mut();
        Vft::sub_balance(&mut state, from, value);
        Vft::add_balance(&mut state, to, value);

        self.emit_event(TokenEvent::Transfer { from, to, value })
            .expect("event emission failed");
        true
    }

    #[export(route = "approve")]
    pub fn approve(&mut self, spender: ActorId, value: u128) -> bool {
        let owner = msg::source();
        assert!(spender != ActorId::zero(), "zero spender");

        Vft::set_allowance(&mut self.state.borrow_mut(), owner, spender, value);
        self.emit_event(TokenEvent::Approval {
            owner,
            spender,
            value,
        })
        .expect("event emission failed");
        true
    }

    #[export(route = "transfer_from")]
    pub fn transfer_from(&mut self, from: ActorId, to: ActorId, value: u128) -> bool {
        let spender = msg::source();
        assert!(to != ActorId::zero(), "zero recipient");

        let mut state = self.state.borrow_mut();
        Vft::spend_allowance(&mut state, from, spender, value);
        Vft::sub_balance(&mut state, from, value);
        Vft::add_balance(&mut state, to, value);

        self.emit_event(TokenEvent::Transfer { from, to, value })
            .expect("event emission failed");
        true
    }

    #[export(route = "mint")]
    pub fn mint(&mut self, to: ActorId, value: u128) -> bool {
        let admin = msg::source();
        assert!(admin == self.state.borrow().admin, "admin only");
        assert!(to != ActorId::zero(), "zero recipient");

        let mut state = self.state.borrow_mut();
        state.total_supply += value;
        Vft::add_balance(&mut state, to, value);

        self.emit_event(TokenEvent::Transfer {
            from: ActorId::zero(),
            to,
            value,
        })
        .expect("event emission failed");
        self.emit_event(TokenEvent::Minted { to, value })
            .expect("event emission failed");
        true
    }
}

pub struct Program {
    state: RefCell<TokenState>,
}

#[sails_rs::program]
impl Program {
    pub fn create(name: String, symbol: String, decimals: u8, admin: ActorId) -> Self {
        Self {
            state: RefCell::new(TokenState {
                admin,
                name,
                symbol,
                decimals,
                total_supply: 0,
                balances: Vec::new(),
                allowances: Vec::new(),
            }),
        }
    }

    pub fn vft(&self) -> Vft<'_> {
        Vft::new(&self.state)
    }
}
