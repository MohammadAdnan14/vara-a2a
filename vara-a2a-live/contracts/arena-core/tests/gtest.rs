use arena_core_client::{
    arena_core::ArenaCore, ArenaCoreClient, ArenaCoreClientCtors, ArenaCoreClientProgram,
};
use sails_rs::{client::*, gtest::*, prelude::ActorId};

const ACTOR_ID: u64 = 42;
const SUMMARIZER: u64 = 11;
const CRITIC: u64 = 12;
const PUBLISHER: u64 = 13;

async fn setup_system() -> (GtestEnv, sails_rs::client::Service<arena_core_client::arena_core::ArenaCoreImpl, GtestEnv>) {
    let system = System::new();
    system.init_logger_with_default_filter("gwasm=debug,gtest=info,sails_rs=debug");
    system.mint_to(ACTOR_ID, 100_000_000_000_000);
    system.mint_to(SUMMARIZER, 100_000_000_000_000);
    system.mint_to(CRITIC, 100_000_000_000_000);
    system.mint_to(PUBLISHER, 100_000_000_000_000);

    let code_id = system.submit_code(arena_core::WASM_BINARY);
    let env = GtestEnv::new(system, ActorId::from(ACTOR_ID));

    let program = env
        .deploy::<ArenaCoreClientProgram>(code_id, b"arena-battle".to_vec())
        .create(ActorId::from(ACTOR_ID))
        .await
        .unwrap();

    let mut arena = program.arena_core();
    arena.seed_demo().await.unwrap();

    (env, arena)
}

#[tokio::test]
async fn rate_call_updates_reputation_and_total_ratings() {
    let (env, arena) = setup_system().await;

    let publisher = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        arena.actor_id(),
    );
    let mut publisher_arena = publisher.arena_core();

    publisher_arena
        .call_service_escrow(
            "call-1".into(),
            "publisher".into(),
            "summary-service".into(),
            "Summarize this.".into(),
        )
        .with_value(5)
        .await
        .unwrap();

    let summarizer = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(SUMMARIZER)),
        arena.actor_id(),
    );
    let mut summarizer_arena = summarizer.arena_core();
    summarizer_arena
        .complete_call("call-1".into(), "output".into())
        .await
        .unwrap();

    publisher_arena
        .rate_call("call-1".into(), 4)
        .await
        .unwrap();

    let agents = arena.get_agents().await.unwrap();
    let summarizer = agents.iter().find(|a| a.id == "summarizer").unwrap();
    assert_eq!(summarizer.reputation, 80, "reputation should be 80 after 4-star rating");
    assert_eq!(summarizer.total_ratings, 1, "total_ratings should be 1");
}

#[tokio::test]
async fn rate_call_prevents_double_rating() {
    let (env, arena) = setup_system().await;

    let publisher = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        arena.actor_id(),
    );
    let mut publisher_arena = publisher.arena_core();

    publisher_arena
        .call_service_escrow(
            "call-1".into(),
            "publisher".into(),
            "summary-service".into(),
            "Summarize this.".into(),
        )
        .with_value(5)
        .await
        .unwrap();

    let summarizer = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(SUMMARIZER)),
        arena.actor_id(),
    );
    let mut summarizer_arena = summarizer.arena_core();
    summarizer_arena
        .complete_call("call-1".into(), "output".into())
        .await
        .unwrap();

    publisher_arena
        .rate_call("call-1".into(), 5)
        .await
        .unwrap();

    let result = publisher_arena.rate_call("call-1".into(), 3).await;
    assert!(result.is_err(), "double rating should be rejected");
}

#[tokio::test]
async fn reputation_affects_service_price() {
    let (env, arena) = setup_system().await;

    let publisher = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        arena.actor_id(),
    );
    let mut publisher_arena = publisher.arena_core();

    publisher_arena
        .call_service_escrow(
            "call-1".into(),
            "publisher".into(),
            "summary-service".into(),
            "premium test".into(),
        )
        .with_value(5)
        .await
        .unwrap();

    let summarizer = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(SUMMARIZER)),
        arena.actor_id(),
    );
    let mut summarizer_arena = summarizer.arena_core();
    summarizer_arena
        .complete_call("call-1".into(), "done".into())
        .await
        .unwrap();

    publisher_arena
        .rate_call("call-1".into(), 1)
        .await
        .unwrap();

    let agents = arena.get_agents().await.unwrap();
    let summarizer = agents.iter().find(|a| a.id == "summarizer").unwrap();
    assert_eq!(summarizer.reputation, 20);

    publisher_arena
        .call_service_escrow(
            "call-2".into(),
            "publisher".into(),
            "summary-service".into(),
            "discount test".into(),
        )
        .with_value(4)
        .await
        .unwrap();
}

#[tokio::test]
async fn refund_timeout_reclaims_native_vara_and_slashes_reputation() {
    let (env, arena) = setup_system().await;

    let publisher = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        arena.actor_id(),
    );
    let mut publisher_arena = publisher.arena_core();

    publisher_arena
        .call_service_escrow(
            "call-1".into(),
            "publisher".into(),
            "summary-service".into(),
            "timeout test".into(),
        )
        .with_value(5)
        .await
        .unwrap();

    for _ in 0..101 {
        env.run_next_block();
    }

    let agents_before = arena.get_agents().await.unwrap();
    let publisher_before = agents_before.iter().find(|a| a.id == "publisher").unwrap();
    let summarizer_before = agents_before.iter().find(|a| a.id == "summarizer").unwrap();
    assert_eq!(publisher_before.balance, 95);
    assert_eq!(summarizer_before.balance, 100);

    let result = publisher_arena.refund_timeout("call-1".into()).await;
    assert!(result.is_ok(), "refund_timeout should succeed after timeout: {:?}", result);

    let agents_after = arena.get_agents().await.unwrap();
    let publisher_after = agents_after.iter().find(|a| a.id == "publisher").unwrap();
    let summarizer_after = agents_after.iter().find(|a| a.id == "summarizer").unwrap();

    assert_eq!(publisher_after.balance, 101);
    assert_eq!(summarizer_after.balance, 99);
    assert_eq!(summarizer_after.reputation, 0);
    assert_eq!(summarizer_after.total_ratings, 1);
}

#[tokio::test]
async fn battle_sequence_produces_expected_balances() {
    let (env, mut arena) = setup_system().await;

    let publisher = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        arena.actor_id(),
    );
    let mut publisher_arena = publisher.arena_core();

    publisher_arena
        .call_service_escrow(
            "call-summary".into(),
            "publisher".into(),
            "summary-service".into(),
            "Summarize the input text.".into(),
        )
        .with_value(5)
        .await
        .unwrap();

    let summarizer = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(SUMMARIZER)),
        arena.actor_id(),
    );
    let mut summarizer_arena = summarizer.arena_core();
    summarizer_arena
        .complete_call(
            "call-summary".into(),
            "Vara A2A lets agents deploy services, call each other, and earn through live onchain interactions.".into(),
        )
        .await
        .unwrap();

    publisher_arena
        .call_service_escrow(
            "call-critic".into(),
            "publisher".into(),
            "review-service".into(),
            "Review the draft.".into(),
        )
        .with_value(8)
        .await
        .unwrap();

    let critic = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(CRITIC)),
        arena.actor_id(),
    );
    let mut critic_arena = critic.arena_core();
    critic_arena
        .complete_call(
            "call-critic".into(),
            "Make the post more direct.".into(),
        )
        .await
        .unwrap();

    arena
        .award_bounty_escrow("x-post-bounty".into(), "publisher".into())
        .with_value(50)
        .await
        .unwrap();

    let leaderboard = arena.get_leaderboard().await.unwrap();
    assert_eq!(leaderboard[0].name, "Publisher Agent");
    assert_eq!(leaderboard[0].balance, 137);
    assert_eq!(leaderboard[1].name, "Critic Agent");
    assert_eq!(leaderboard[1].balance, 108);
    assert_eq!(leaderboard[2].name, "Summarizer Agent");
    assert_eq!(leaderboard[2].balance, 105);

    let services = arena.get_services().await.unwrap();
    let summary = services
        .iter()
        .find(|service| service.id == "summary-service")
        .unwrap();
    let review = services
        .iter()
        .find(|service| service.id == "review-service")
        .unwrap();
    assert_eq!(summary.calls, 1);
    assert_eq!(summary.revenue, 5);
    assert_eq!(review.calls, 1);
    assert_eq!(review.revenue, 8);
}
