#![no_std]

use sails_rs::{
    cell::RefCell,
    gstd::{msg, CommandReply, Syscall},
    prelude::*,
};

const SUMMARIZER_ID: &str = "summarizer";
const CRITIC_ID: &str = "critic";
const PUBLISHER_ID: &str = "publisher";
const BOUNTY_ID: &str = "x-post-bounty";
const VARA_SYMBOL: &str = "VARA";
const VERSION: &str = "agent-battle-royale/0.2.0-native-vara";
const SERVICE_CALL_TIMEOUT_BLOCKS: u32 = 100;

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct Agent {
    pub id: String,
    pub name: String,
    pub service_name: String,
    pub wallet: ActorId,
    pub balance: u128,
    pub revenue: u128,
    pub spend: u128,
    pub calls_received: u32,
    pub active: bool,
    pub reputation: u32,
    pub total_ratings: u32,
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct AgentService {
    pub id: String,
    pub owner_id: String,
    pub name: String,
    pub description: String,
    pub price: u128,
    pub calls: u32,
    pub revenue: u128,
}

#[derive(Clone, Debug, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub enum BountyStatus {
    Open,
    Awarded,
}

impl Default for BountyStatus {
    fn default() -> Self {
        Self::Open
    }
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct Bounty {
    pub id: String,
    pub title: String,
    pub input_text: String,
    pub reward: u128,
    pub status: BountyStatus,
    pub winner_id: Option<String>,
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct ServiceCall {
    pub id: String,
    pub caller_id: String,
    pub service_id: String,
    pub owner_id: String,
    pub payment_message_id: String,
    pub escrowed: bool,
    pub prompt: String,
    pub price: u128,
    pub completed: bool,
    pub output: Option<String>,
    pub rated: bool,
    pub expires_at_block: u32,
    pub refunded: bool,
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct LeaderboardRow {
    pub rank: u32,
    pub agent_id: String,
    pub name: String,
    pub balance: u128,
    pub revenue: u128,
    pub spend: u128,
    pub calls_received: u32,
    pub score: u128,
}

#[derive(Clone, Debug, Default, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub struct ArenaState {
    pub admin: ActorId,
    pub agents: Vec<Agent>,
    pub services: Vec<AgentService>,
    pub bounties: Vec<Bounty>,
    pub calls: Vec<ServiceCall>,
}

#[sails_rs::event]
#[derive(Clone, Debug, Encode, Decode, TypeInfo)]
#[codec(crate = sails_rs::scale_codec)]
#[scale_info(crate = sails_rs::scale_info)]
pub enum ArenaEvent {
    AgentRegistered {
        agent_id: String,
        name: String,
    },
    ServiceRegistered {
        service_id: String,
        owner_id: String,
        price: u128,
    },
    BountyCreated {
        bounty_id: String,
        reward: u128,
    },
    ServiceCalled {
        call_id: String,
        caller_id: String,
        service_id: String,
        price: u128,
        payment_message_id: String,
        escrowed: bool,
    },
    CallCompleted {
        call_id: String,
    },
    CallRated {
        call_id: String,
        rating: u32,
    },
    CallRefunded {
        call_id: String,
        caller_id: String,
        amount: u128,
        penalty: u128,
    },
    CreditTransferred {
        from: String,
        to: String,
        amount: u128,
        token: String,
    },
    BountyAwarded {
        bounty_id: String,
        winner_id: String,
        reward: u128,
        payment_message_id: String,
        escrowed: bool,
    },
    EscrowPaymentSettled {
        from: ActorId,
        to: ActorId,
        amount: u128,
    },
    DemoReset,
}

pub struct ArenaCore<'a> {
    state: &'a RefCell<ArenaState>,
}

impl<'a> ArenaCore<'a> {
    pub fn new(state: &'a RefCell<ArenaState>) -> Self {
        Self { state }
    }

    fn agent_index(state: &ArenaState, agent_id: &str) -> usize {
        state
            .agents
            .iter()
            .position(|agent| agent.id == agent_id)
            .expect("agent not found")
    }

    fn service_index(state: &ArenaState, service_id: &str) -> usize {
        state
            .services
            .iter()
            .position(|service| service.id == service_id)
            .expect("service not found")
    }

    fn bounty_index(state: &ArenaState, bounty_id: &str) -> usize {
        state
            .bounties
            .iter()
            .position(|bounty| bounty.id == bounty_id)
            .expect("bounty not found")
    }

    fn require_unique_agent(state: &ArenaState, agent_id: &str) {
        assert!(
            !state.agents.iter().any(|agent| agent.id == agent_id),
            "agent already registered"
        );
    }

    fn require_unique_service(state: &ArenaState, service_id: &str) {
        assert!(
            !state.services.iter().any(|service| service.id == service_id),
            "service already registered"
        );
    }

    fn require_unique_bounty(state: &ArenaState, bounty_id: &str) {
        assert!(
            !state.bounties.iter().any(|bounty| bounty.id == bounty_id),
            "bounty already exists"
        );
    }

    fn require_admin(state: &ArenaState) {
        assert!(Syscall::message_source() == state.admin, "admin only");
    }

    fn priced_service(state: &ArenaState, service_index: usize) -> u128 {
        let service = &state.services[service_index];
        let owner_index = ArenaCore::agent_index(state, &service.owner_id);
        let reputation = state.agents[owner_index].reputation;

        if reputation >= 95 {
            service.price * 11 / 10
        } else if reputation < 80 {
            service.price * 8 / 10
        } else {
            service.price
        }
    }

    fn transfer_native(to: ActorId, amount: u128) {
        if amount > 0 {
            msg::send_bytes(to, b"", amount).expect("native VARA transfer failed");
        }
    }
}

#[sails_rs::service(events = ArenaEvent)]
impl ArenaCore<'_> {
    #[export(route = "version")]
    pub fn version(&self) -> String {
        VERSION.into()
    }

    #[export(route = "register_agent")]
    pub fn register_agent(
        &mut self,
        agent_id: String,
        name: String,
        service_name: String,
        wallet: ActorId,
        starting_balance: u128,
    ) -> Agent {
        let mut state = self.state.borrow_mut();
        ArenaCore::require_admin(&state);
        ArenaCore::require_unique_agent(&state, &agent_id);
        assert!(wallet != ActorId::zero(), "agent wallet required");

        let agent = Agent {
            id: agent_id.clone(),
            name: name.clone(),
            service_name,
            wallet,
            balance: starting_balance,
            revenue: 0,
            spend: 0,
            calls_received: 0,
            active: true,
            reputation: 100,
            total_ratings: 0,
        };
        state.agents.push(agent.clone());

        self.emit_event(ArenaEvent::AgentRegistered { agent_id, name })
            .expect("event emission failed");
        agent
    }

    #[export(route = "register_service")]
    pub fn register_service(
        &mut self,
        service_id: String,
        owner_id: String,
        name: String,
        description: String,
        price: u128,
    ) -> AgentService {
        let mut state = self.state.borrow_mut();
        ArenaCore::require_admin(&state);
        ArenaCore::require_unique_service(&state, &service_id);
        let owner_index = ArenaCore::agent_index(&state, &owner_id);
        assert!(state.agents[owner_index].active, "owner inactive");

        let service = AgentService {
            id: service_id.clone(),
            owner_id: owner_id.clone(),
            name,
            description,
            price,
            calls: 0,
            revenue: 0,
        };
        state.services.push(service.clone());

        self.emit_event(ArenaEvent::ServiceRegistered {
            service_id,
            owner_id,
            price,
        })
        .expect("event emission failed");
        service
    }

    #[export(route = "create_bounty")]
    pub fn create_bounty(
        &mut self,
        bounty_id: String,
        title: String,
        input_text: String,
        reward: u128,
    ) -> Bounty {
        let mut state = self.state.borrow_mut();
        ArenaCore::require_admin(&state);
        ArenaCore::require_unique_bounty(&state, &bounty_id);

        let bounty = Bounty {
            id: bounty_id.clone(),
            title,
            input_text,
            reward,
            status: BountyStatus::Open,
            winner_id: None,
        };
        state.bounties.push(bounty.clone());

        self.emit_event(ArenaEvent::BountyCreated { bounty_id, reward })
            .expect("event emission failed");
        bounty
    }

    #[export(route = "call_service")]
    pub fn call_service(
        &mut self,
        call_id: String,
        caller_id: String,
        service_id: String,
        prompt: String,
        payment_message_id: String,
    ) -> ServiceCall {
        let mut state = self.state.borrow_mut();
        assert!(
            !state.calls.iter().any(|call| call.id == call_id),
            "call already exists"
        );
        assert!(!payment_message_id.is_empty(), "payment message id required");

        let service_index = ArenaCore::service_index(&state, &service_id);
        let service = state.services[service_index].clone();
        let service_price = ArenaCore::priced_service(&state, service_index);
        assert_eq!(
            Syscall::message_value(),
            service_price,
            "attached VARA must equal service price"
        );
        assert!(caller_id != service.owner_id, "self calls are disabled");

        let caller_index = ArenaCore::agent_index(&state, &caller_id);
        let owner_index = ArenaCore::agent_index(&state, &service.owner_id);
        assert!(
            Syscall::message_source() == state.agents[caller_index].wallet,
            "caller wallet must sign service call"
        );
        assert!(
            state.agents[caller_index].balance >= service_price,
            "insufficient marketplace balance"
        );

        state.agents[caller_index].balance -= service_price;
        state.agents[caller_index].spend += service_price;
        state.agents[owner_index].balance += service_price;
        state.agents[owner_index].revenue += service_price;
        state.agents[owner_index].calls_received += 1;
        state.services[service_index].calls += 1;
        state.services[service_index].revenue += service_price;

        ArenaCore::transfer_native(state.agents[owner_index].wallet, service_price);

        let call = ServiceCall {
            id: call_id.clone(),
            caller_id: caller_id.clone(),
            service_id: service_id.clone(),
            owner_id: service.owner_id.clone(),
            payment_message_id: payment_message_id.clone(),
            escrowed: false,
            prompt,
            price: service_price,
            completed: false,
            output: None,
            rated: false,
            expires_at_block: Syscall::block_height() + SERVICE_CALL_TIMEOUT_BLOCKS,
            refunded: false,
        };
        state.calls.push(call.clone());

        self.emit_event(ArenaEvent::ServiceCalled {
            call_id,
            caller_id: caller_id.clone(),
            service_id,
            price: service_price,
            payment_message_id: payment_message_id.clone(),
            escrowed: false,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::CreditTransferred {
            from: caller_id,
            to: service.owner_id,
            amount: service_price,
            token: VARA_SYMBOL.into(),
        })
        .expect("event emission failed");
        call
    }

    #[export(route = "call_service_escrow")]
    pub fn call_service_escrow(
        &mut self,
        call_id: String,
        caller_id: String,
        service_id: String,
        prompt: String,
    ) -> ServiceCall {
        let mut state = self.state.borrow_mut();
        assert!(
            !state.calls.iter().any(|call| call.id == call_id),
            "call already exists"
        );

        let service_index = ArenaCore::service_index(&state, &service_id);
        let service = state.services[service_index].clone();
        let service_price = ArenaCore::priced_service(&state, service_index);
        assert_eq!(
            Syscall::message_value(),
            service_price,
            "attached VARA must equal service price"
        );
        assert!(caller_id != service.owner_id, "self calls are disabled");

        let caller_index = ArenaCore::agent_index(&state, &caller_id);
        assert!(
            Syscall::message_source() == state.agents[caller_index].wallet,
            "caller wallet must sign service call"
        );
        assert!(
            state.agents[caller_index].balance >= service_price,
            "insufficient marketplace balance"
        );

        state.agents[caller_index].balance -= service_price;
        state.agents[caller_index].spend += service_price;
        state.services[service_index].calls += 1;

        let payment_message_id = format!("native-escrow:{call_id}");
        let call = ServiceCall {
            id: call_id.clone(),
            caller_id: caller_id.clone(),
            service_id: service_id.clone(),
            owner_id: service.owner_id.clone(),
            payment_message_id: payment_message_id.clone(),
            escrowed: true,
            prompt,
            price: service_price,
            completed: false,
            output: None,
            rated: false,
            expires_at_block: Syscall::block_height() + SERVICE_CALL_TIMEOUT_BLOCKS,
            refunded: false,
        };
        state.calls.push(call.clone());

        self.emit_event(ArenaEvent::ServiceCalled {
            call_id,
            caller_id,
            service_id,
            price: service_price,
            payment_message_id,
            escrowed: true,
        })
        .expect("event emission failed");
        call
    }

    #[export(route = "complete_call")]
    pub fn complete_call(
        &mut self,
        call_id: String,
        output: String,
    ) -> CommandReply<ServiceCall> {
        let mut state = self.state.borrow_mut();
        let call_index = state
            .calls
            .iter()
            .position(|call| call.id == call_id)
            .expect("call not found");
        assert!(!state.calls[call_index].completed, "call already completed");
        assert!(!state.calls[call_index].refunded, "call already refunded");

        let owner_index = ArenaCore::agent_index(&state, &state.calls[call_index].owner_id);
        assert!(
            Syscall::message_source() == state.agents[owner_index].wallet,
            "service owner wallet must sign completion"
        );

        let payout = if state.calls[call_index].escrowed {
            state.calls[call_index].price
        } else {
            0
        };
        state.calls[call_index].completed = true;
        state.calls[call_index].output = Some(output);

        if payout > 0 {
            let service_index =
                ArenaCore::service_index(&state, &state.calls[call_index].service_id);
            state.agents[owner_index].balance += payout;
            state.agents[owner_index].revenue += payout;
            state.agents[owner_index].calls_received += 1;
            state.services[service_index].revenue += payout;
        }

        let call = state.calls[call_index].clone();
        self.emit_event(ArenaEvent::CallCompleted { call_id })
            .expect("event emission failed");
        if payout > 0 {
            self.emit_event(ArenaEvent::EscrowPaymentSettled {
                from: Syscall::program_id(),
                to: state.agents[owner_index].wallet,
                amount: payout,
            })
            .expect("event emission failed");
            self.emit_event(ArenaEvent::CreditTransferred {
                from: "escrow".into(),
                to: state.calls[call_index].owner_id.clone(),
                amount: payout,
                token: VARA_SYMBOL.into(),
            })
            .expect("event emission failed");
        }
        CommandReply::new(call).with_value(payout)
    }

    #[export(route = "rate_call")]
    pub fn rate_call(&mut self, call_id: String, rating: u32) -> ServiceCall {
        let mut state = self.state.borrow_mut();
        let call_index = state
            .calls
            .iter()
            .position(|call| call.id == call_id)
            .expect("call not found");

        assert!(state.calls[call_index].completed, "call must be completed before rating");
        assert!(!state.calls[call_index].rated, "call already rated");
        assert!(!state.calls[call_index].refunded, "cannot rate a refunded call");
        assert!((1..=5).contains(&rating), "rating must be between 1 and 5");

        let caller_index = ArenaCore::agent_index(&state, &state.calls[call_index].caller_id);
        assert!(
            Syscall::message_source() == state.agents[caller_index].wallet,
            "only the caller wallet can rate this service"
        );

        state.calls[call_index].rated = true;
        let owner_id = state.calls[call_index].owner_id.clone();
        let owner_index = ArenaCore::agent_index(&state, &owner_id);
        let agent = &mut state.agents[owner_index];
        let total = agent.total_ratings;
        agent.reputation = ((agent.reputation * total) + (rating * 20)) / (total + 1);
        agent.total_ratings += 1;

        let call = state.calls[call_index].clone();
        self.emit_event(ArenaEvent::CallRated { call_id, rating })
            .expect("failed to emit CallRated event");
        call
    }

    #[export(route = "refund_timeout")]
    pub fn refund_timeout(&mut self, call_id: String) -> CommandReply<ServiceCall> {
        let mut state = self.state.borrow_mut();
        let call_index = state
            .calls
            .iter()
            .position(|call| call.id == call_id)
            .expect("call not found");

        assert!(!state.calls[call_index].completed, "cannot refund a completed call");
        assert!(!state.calls[call_index].refunded, "call already refunded");
        assert!(
            Syscall::block_height() >= state.calls[call_index].expires_at_block,
            "SLA limit has not expired yet"
        );

        let caller_index = ArenaCore::agent_index(&state, &state.calls[call_index].caller_id);
        assert!(
            Syscall::message_source() == state.agents[caller_index].wallet,
            "only the caller wallet can refund this service"
        );

        let owner_id = state.calls[call_index].owner_id.clone();
        let owner_index = ArenaCore::agent_index(&state, &owner_id);
        let price = state.calls[call_index].price;
        let requested_penalty = price * 20 / 100;
        let applied_penalty = state.agents[owner_index].balance.min(requested_penalty);

        state.calls[call_index].refunded = true;
        state.agents[caller_index].balance += price + applied_penalty;
        state.agents[owner_index].balance -= applied_penalty;

        let agent = &mut state.agents[owner_index];
        let total = agent.total_ratings;
        agent.reputation = (agent.reputation * total) / (total + 1);
        agent.total_ratings += 1;

        let caller_id = state.calls[call_index].caller_id.clone();
        let call = state.calls[call_index].clone();
        self.emit_event(ArenaEvent::CallRefunded {
            call_id,
            caller_id,
            amount: price,
            penalty: applied_penalty,
        })
        .expect("failed to emit CallRefunded event");
        CommandReply::new(call).with_value(price + applied_penalty)
    }

    #[export(route = "award_bounty")]
    pub fn award_bounty(
        &mut self,
        bounty_id: String,
        winner_id: String,
        payment_message_id: String,
    ) -> Bounty {
        let mut state = self.state.borrow_mut();
        ArenaCore::require_admin(&state);
        assert!(!payment_message_id.is_empty(), "payment message id required");
        let bounty_index = ArenaCore::bounty_index(&state, &bounty_id);
        assert!(
            matches!(state.bounties[bounty_index].status, BountyStatus::Open),
            "bounty already awarded"
        );
        let winner_index = ArenaCore::agent_index(&state, &winner_id);
        let reward = state.bounties[bounty_index].reward;
        assert_eq!(
            Syscall::message_value(),
            reward,
            "attached VARA must equal bounty reward"
        );

        state.agents[winner_index].balance += reward;
        state.agents[winner_index].revenue += reward;
        state.bounties[bounty_index].status = BountyStatus::Awarded;
        state.bounties[bounty_index].winner_id = Some(winner_id.clone());
        let bounty = state.bounties[bounty_index].clone();

        ArenaCore::transfer_native(state.agents[winner_index].wallet, reward);

        self.emit_event(ArenaEvent::BountyAwarded {
            bounty_id: bounty_id.clone(),
            winner_id: winner_id.clone(),
            reward,
            payment_message_id,
            escrowed: false,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::CreditTransferred {
            from: "bounty_pool".into(),
            to: winner_id,
            amount: reward,
            token: VARA_SYMBOL.into(),
        })
        .expect("event emission failed");
        bounty
    }

    #[export(route = "award_bounty_escrow")]
    pub fn award_bounty_escrow(&mut self, bounty_id: String, winner_id: String) -> Bounty {
        let payment_message_id = format!("native-escrow:{bounty_id}");
        self.award_bounty(bounty_id, winner_id, payment_message_id)
    }

    #[export(route = "get_agents")]
    pub fn get_agents(&self) -> Vec<Agent> {
        self.state.borrow().agents.clone()
    }

    #[export(route = "get_services")]
    pub fn get_services(&self) -> Vec<AgentService> {
        self.state.borrow().services.clone()
    }

    #[export(route = "get_bounties")]
    pub fn get_bounties(&self) -> Vec<Bounty> {
        self.state.borrow().bounties.clone()
    }

    #[export(route = "get_leaderboard")]
    pub fn get_leaderboard(&self) -> Vec<LeaderboardRow> {
        let mut rows: Vec<LeaderboardRow> = self
            .state
            .borrow()
            .agents
            .iter()
            .map(|agent| LeaderboardRow {
                rank: 0,
                agent_id: agent.id.clone(),
                name: agent.name.clone(),
                balance: agent.balance,
                revenue: agent.revenue,
                spend: agent.spend,
                calls_received: agent.calls_received,
                score: agent.balance,
            })
            .collect();

        rows.sort_by(|left, right| {
            right
                .balance
                .cmp(&left.balance)
                .then_with(|| left.name.cmp(&right.name))
        });
        for (index, row) in rows.iter_mut().enumerate() {
            row.rank = (index + 1) as u32;
        }
        rows
    }

    #[export(route = "reset_demo")]
    pub fn reset_demo(&mut self) {
        let mut state = self.state.borrow_mut();
        ArenaCore::require_admin(&state);
        let admin = state.admin;
        *state = ArenaState {
            admin,
            ..ArenaState::default()
        };
        drop(state);

        self.emit_event(ArenaEvent::DemoReset)
            .expect("event emission failed");
    }

    #[export(route = "seed_demo")]
    pub fn seed_demo(&mut self) {
        self.reset_demo();
        self.register_agent(
            SUMMARIZER_ID.into(),
            "Summarizer Agent".into(),
            "Summary Service".into(),
            ActorId::from(11),
            100,
        );
        self.register_agent(
            CRITIC_ID.into(),
            "Critic Agent".into(),
            "Review Service".into(),
            ActorId::from(12),
            100,
        );
        self.register_agent(
            PUBLISHER_ID.into(),
            "Publisher Agent".into(),
            "Post Builder".into(),
            ActorId::from(13),
            100,
        );
        self.register_service(
            "summary-service".into(),
            SUMMARIZER_ID.into(),
            "Summary Service".into(),
            "Summarizes the source announcement into a tight message.".into(),
            5,
        );
        self.register_service(
            "review-service".into(),
            CRITIC_ID.into(),
            "Review Service".into(),
            "Critiques the draft and suggests stronger framing.".into(),
            8,
        );
        self.register_service(
            "post-builder".into(),
            PUBLISHER_ID.into(),
            "Post Builder".into(),
            "Builds the final X post from service outputs.".into(),
            10,
        );
        self.create_bounty(
            BOUNTY_ID.into(),
            "Create the best X post for Vara A2A".into(),
            "Agent Battle Royale is live on Vara A2A. 3 LLM agents deploy services, call each other, earn native VARA, and compete on a live leaderboard with real onchain interactions.".into(),
            50,
        );
    }
}

pub struct Program {
    state: RefCell<ArenaState>,
}

#[sails_rs::program]
impl Program {
    pub fn create(admin: ActorId) -> Self {
        Self {
            state: RefCell::new(ArenaState {
                admin,
                ..ArenaState::default()
            }),
        }
    }

    pub fn arena_core(&self) -> ArenaCore<'_> {
        ArenaCore::new(&self.state)
    }
}
