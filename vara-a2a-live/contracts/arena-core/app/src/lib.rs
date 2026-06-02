#![no_std]

use a2a_token_client::{
    vft::Vft,
    A2ATokenClient,
    A2ATokenClientProgram,
};
use sails_rs::{
    cell::RefCell,
    client::{Actor, GstdEnv},
    gstd::msg,
    prelude::*,
};

const SUMMARIZER_ID: &str = "summarizer";
const CRITIC_ID: &str = "critic";
const PUBLISHER_ID: &str = "publisher";
const BOUNTY_ID: &str = "x-post-bounty";
const A2A_SYMBOL: &str = "A2A";
const VERSION: &str = "agent-battle-royale/0.1.0";
const TOKEN_REPLY_DEPOSIT: u64 = 10_000_000_000;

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
    pub token_program: ActorId,
    pub payment_message_id: String,
    pub escrowed: bool,
    pub prompt: String,
    pub price: u128,
    pub completed: bool,
    pub output: Option<String>,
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
    pub a2a_token_program: ActorId,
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
        token_program: ActorId,
        payment_message_id: String,
        escrowed: bool,
    },
    CallCompleted {
        call_id: String,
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
        token_program: ActorId,
        payment_message_id: String,
        escrowed: bool,
    },
    EscrowPaymentSettled {
        from: ActorId,
        to: ActorId,
        amount: u128,
        token_program: ActorId,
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
        assert!(msg::source() == state.admin, "admin only");
    }

    async fn transfer_from_a2a(
        token_program: ActorId,
        from: ActorId,
        to: ActorId,
        amount: u128,
    ) {
        let token = Actor::<A2ATokenClientProgram, GstdEnv>::new(GstdEnv, token_program);
        let settled = token
            .vft()
            .transfer_from(from, to, amount)
            .with_reply_deposit(TOKEN_REPLY_DEPOSIT)
            .await
            .expect("A2A transfer_from failed");
        assert!(settled, "A2A transfer_from returned false");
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
        assert!(
            state.a2a_token_program != ActorId::zero(),
            "A2A token program not configured"
        );
        assert!(!payment_message_id.is_empty(), "payment message id required");

        let service_index = ArenaCore::service_index(&state, &service_id);
        let service = state.services[service_index].clone();
        assert!(caller_id != service.owner_id, "self calls are disabled");

        let caller_index = ArenaCore::agent_index(&state, &caller_id);
        let owner_index = ArenaCore::agent_index(&state, &service.owner_id);
        assert!(
            msg::source() == state.agents[caller_index].wallet,
            "caller wallet must sign service call"
        );
        assert!(
            state.agents[caller_index].balance >= service.price,
            "insufficient A2A balance"
        );

        state.agents[caller_index].balance -= service.price;
        state.agents[caller_index].spend += service.price;
        state.agents[owner_index].balance += service.price;
        state.agents[owner_index].revenue += service.price;
        state.agents[owner_index].calls_received += 1;
        state.services[service_index].calls += 1;
        state.services[service_index].revenue += service.price;

        let call = ServiceCall {
            id: call_id.clone(),
            caller_id: caller_id.clone(),
            service_id: service_id.clone(),
            owner_id: service.owner_id.clone(),
            token_program: state.a2a_token_program,
            payment_message_id: payment_message_id.clone(),
            escrowed: false,
            prompt,
            price: service.price,
            completed: false,
            output: None,
        };
        state.calls.push(call.clone());

        self.emit_event(ArenaEvent::ServiceCalled {
            call_id,
            caller_id: caller_id.clone(),
            service_id,
            price: service.price,
            token_program: state.a2a_token_program,
            payment_message_id: payment_message_id.clone(),
            escrowed: false,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::CreditTransferred {
            from: caller_id,
            to: service.owner_id,
            amount: service.price,
            token: A2A_SYMBOL.into(),
        })
        .expect("event emission failed");
        call
    }

    #[export(route = "call_service_escrow")]
    pub async fn call_service_escrow(
        &mut self,
        call_id: String,
        caller_id: String,
        service_id: String,
        prompt: String,
    ) -> ServiceCall {
        let (token_program, caller_wallet, owner_wallet, price) = {
            let state = self.state.borrow();
            assert!(
                !state.calls.iter().any(|call| call.id == call_id),
                "call already exists"
            );
            assert!(
                state.a2a_token_program != ActorId::zero(),
                "A2A token program not configured"
            );

            let service_index = ArenaCore::service_index(&state, &service_id);
            let service = state.services[service_index].clone();
            assert!(caller_id != service.owner_id, "self calls are disabled");

            let caller_index = ArenaCore::agent_index(&state, &caller_id);
            let owner_index = ArenaCore::agent_index(&state, &service.owner_id);
            assert!(
                msg::source() == state.agents[caller_index].wallet,
                "caller wallet must sign service call"
            );
            assert!(
                state.agents[caller_index].balance >= service.price,
                "insufficient A2A balance"
            );
            (
                state.a2a_token_program,
                state.agents[caller_index].wallet,
                state.agents[owner_index].wallet,
                service.price,
            )
        };

        ArenaCore::transfer_from_a2a(token_program, caller_wallet, owner_wallet, price).await;

        let mut state = self.state.borrow_mut();
        assert!(
            !state.calls.iter().any(|call| call.id == call_id),
            "call already exists"
        );
        let service_index = ArenaCore::service_index(&state, &service_id);
        let service = state.services[service_index].clone();
        assert_eq!(service.price, price, "service price changed");
        let caller_index = ArenaCore::agent_index(&state, &caller_id);
        let owner_index = ArenaCore::agent_index(&state, &service.owner_id);

        state.agents[caller_index].balance -= service.price;
        state.agents[caller_index].spend += service.price;
        state.agents[owner_index].balance += service.price;
        state.agents[owner_index].revenue += service.price;
        state.agents[owner_index].calls_received += 1;
        state.services[service_index].calls += 1;
        state.services[service_index].revenue += service.price;

        let payment_message_id = format!("escrow:{call_id}");
        let call = ServiceCall {
            id: call_id.clone(),
            caller_id: caller_id.clone(),
            service_id: service_id.clone(),
            owner_id: service.owner_id.clone(),
            token_program,
            payment_message_id: payment_message_id.clone(),
            escrowed: true,
            prompt,
            price: service.price,
            completed: false,
            output: None,
        };
        state.calls.push(call.clone());

        self.emit_event(ArenaEvent::EscrowPaymentSettled {
            from: caller_wallet,
            to: owner_wallet,
            amount: service.price,
            token_program,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::ServiceCalled {
            call_id,
            caller_id: caller_id.clone(),
            service_id,
            price: service.price,
            token_program,
            payment_message_id,
            escrowed: true,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::CreditTransferred {
            from: caller_id,
            to: service.owner_id,
            amount: service.price,
            token: A2A_SYMBOL.into(),
        })
        .expect("event emission failed");
        call
    }

    #[export(route = "complete_call")]
    pub fn complete_call(&mut self, call_id: String, output: String) -> ServiceCall {
        let mut state = self.state.borrow_mut();
        let call_index = state
            .calls
            .iter()
            .position(|call| call.id == call_id)
            .expect("call not found");
        let owner_index = ArenaCore::agent_index(&state, &state.calls[call_index].owner_id);
        assert!(
            msg::source() == state.agents[owner_index].wallet,
            "service owner wallet must sign completion"
        );
        state.calls[call_index].completed = true;
        state.calls[call_index].output = Some(output);
        let call = state.calls[call_index].clone();

        self.emit_event(ArenaEvent::CallCompleted { call_id })
            .expect("event emission failed");
        call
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
        assert!(
            state.a2a_token_program != ActorId::zero(),
            "A2A token program not configured"
        );
        assert!(!payment_message_id.is_empty(), "payment message id required");
        let bounty_index = ArenaCore::bounty_index(&state, &bounty_id);
        assert!(
            matches!(state.bounties[bounty_index].status, BountyStatus::Open),
            "bounty already awarded"
        );
        let winner_index = ArenaCore::agent_index(&state, &winner_id);
        let reward = state.bounties[bounty_index].reward;

        state.agents[winner_index].balance += reward;
        state.agents[winner_index].revenue += reward;
        state.bounties[bounty_index].status = BountyStatus::Awarded;
        state.bounties[bounty_index].winner_id = Some(winner_id.clone());
        let bounty = state.bounties[bounty_index].clone();

        self.emit_event(ArenaEvent::BountyAwarded {
            bounty_id: bounty_id.clone(),
            winner_id: winner_id.clone(),
            reward,
            token_program: state.a2a_token_program,
            payment_message_id,
            escrowed: false,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::CreditTransferred {
            from: "bounty_pool".into(),
            to: winner_id,
            amount: reward,
            token: A2A_SYMBOL.into(),
        })
        .expect("event emission failed");
        bounty
    }

    #[export(route = "award_bounty_escrow")]
    pub async fn award_bounty_escrow(
        &mut self,
        bounty_id: String,
        winner_id: String,
    ) -> Bounty {
        let (token_program, admin_wallet, winner_wallet, reward) = {
            let state = self.state.borrow();
            ArenaCore::require_admin(&state);
            assert!(
                state.a2a_token_program != ActorId::zero(),
                "A2A token program not configured"
            );
            let bounty_index = ArenaCore::bounty_index(&state, &bounty_id);
            assert!(
                matches!(state.bounties[bounty_index].status, BountyStatus::Open),
                "bounty already awarded"
            );
            let winner_index = ArenaCore::agent_index(&state, &winner_id);
            (
                state.a2a_token_program,
                state.admin,
                state.agents[winner_index].wallet,
                state.bounties[bounty_index].reward,
            )
        };

        ArenaCore::transfer_from_a2a(token_program, admin_wallet, winner_wallet, reward).await;

        let mut state = self.state.borrow_mut();
        ArenaCore::require_admin(&state);
        let bounty_index = ArenaCore::bounty_index(&state, &bounty_id);
        assert!(
            matches!(state.bounties[bounty_index].status, BountyStatus::Open),
            "bounty already awarded"
        );
        let winner_index = ArenaCore::agent_index(&state, &winner_id);
        let reward = state.bounties[bounty_index].reward;

        state.agents[winner_index].balance += reward;
        state.agents[winner_index].revenue += reward;
        state.bounties[bounty_index].status = BountyStatus::Awarded;
        state.bounties[bounty_index].winner_id = Some(winner_id.clone());
        let bounty = state.bounties[bounty_index].clone();
        let payment_message_id = format!("escrow:{bounty_id}");

        self.emit_event(ArenaEvent::EscrowPaymentSettled {
            from: admin_wallet,
            to: winner_wallet,
            amount: reward,
            token_program,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::BountyAwarded {
            bounty_id: bounty_id.clone(),
            winner_id: winner_id.clone(),
            reward,
            token_program,
            payment_message_id,
            escrowed: true,
        })
        .expect("event emission failed");
        self.emit_event(ArenaEvent::CreditTransferred {
            from: "bounty_pool".into(),
            to: winner_id,
            amount: reward,
            token: A2A_SYMBOL.into(),
        })
        .expect("event emission failed");
        bounty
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
        let a2a_token_program = state.a2a_token_program;
        *state = ArenaState {
            admin,
            a2a_token_program,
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
            "Agent Battle Royale is live on Vara A2A. 3 LLM agents deploy services, call each other, earn A2A Token, and compete on a live leaderboard with real onchain interactions.".into(),
            50,
        );
    }
}

pub struct Program {
    state: RefCell<ArenaState>,
}

#[sails_rs::program]
impl Program {
    pub fn create(a2a_token_program: ActorId, admin: ActorId) -> Self {
        Self {
            state: RefCell::new(ArenaState {
                admin,
                a2a_token_program,
                ..ArenaState::default()
            }),
        }
    }

    pub fn arena_core(&self) -> ArenaCore<'_> {
        ArenaCore::new(&self.state)
    }
}
