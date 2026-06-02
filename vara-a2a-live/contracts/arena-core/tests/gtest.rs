use a2a_token_client::{
    vft::Vft, A2ATokenClient, A2ATokenClientCtors, A2ATokenClientProgram,
};
use arena_core_client::{
    arena_core::ArenaCore, ArenaCoreClient, ArenaCoreClientCtors, ArenaCoreClientProgram,
};
use sails_rs::{client::*, gtest::*, prelude::ActorId};

const ACTOR_ID: u64 = 42;
const SUMMARIZER: u64 = 11;
const CRITIC: u64 = 12;
const PUBLISHER: u64 = 13;

#[tokio::test]
async fn battle_sequence_produces_expected_balances() {
    let system = System::new();
    system.init_logger_with_default_filter("gwasm=debug,gtest=info,sails_rs=debug");
    system.mint_to(ACTOR_ID, 100_000_000_000_000);
    system.mint_to(SUMMARIZER, 100_000_000_000_000);
    system.mint_to(CRITIC, 100_000_000_000_000);
    system.mint_to(PUBLISHER, 100_000_000_000_000);
    let token_code_id = system.submit_code(a2a_token::WASM_BINARY);
    let program_code_id = system.submit_code(arena_core::WASM_BINARY);
    let env = GtestEnv::new(system, ACTOR_ID.into());

    let token_program = env
        .deploy::<A2ATokenClientProgram>(token_code_id, b"a2a-token".to_vec())
        .create("A2A Token".into(), "A2A".into(), 0, ActorId::from(ACTOR_ID))
        .await
        .unwrap();
    let mut token = token_program.vft();
    token.mint(ActorId::from(SUMMARIZER), 100).await.unwrap();
    token.mint(ActorId::from(CRITIC), 100).await.unwrap();
    token.mint(ActorId::from(PUBLISHER), 100).await.unwrap();
    token.mint(ActorId::from(ACTOR_ID), 50).await.unwrap();

    let program = env
        .deploy::<ArenaCoreClientProgram>(program_code_id, b"arena-battle".to_vec())
        .create(token_program.id(), ActorId::from(ACTOR_ID))
        .await
        .unwrap();

    let mut arena = program.arena_core();

    arena
        .register_agent(
            "summarizer".into(),
            "Summarizer Agent".into(),
            "Summary Service".into(),
            ActorId::from(SUMMARIZER),
            100,
        )
        .await
        .unwrap();
    arena
        .register_agent(
            "critic".into(),
            "Critic Agent".into(),
            "Review Service".into(),
            ActorId::from(CRITIC),
            100,
        )
        .await
        .unwrap();
    arena
        .register_agent(
            "publisher".into(),
            "Publisher Agent".into(),
            "Post Builder".into(),
            ActorId::from(PUBLISHER),
            100,
        )
        .await
        .unwrap();

    arena
        .register_service(
            "summary-service".into(),
            "summarizer".into(),
            "Summary Service".into(),
            "Summarizes the source announcement into a tight message.".into(),
            5,
        )
        .await
        .unwrap();
    arena
        .register_service(
            "review-service".into(),
            "critic".into(),
            "Review Service".into(),
            "Critiques the draft and suggests stronger framing.".into(),
            8,
        )
        .await
        .unwrap();
    arena
        .register_service(
            "post-builder".into(),
            "publisher".into(),
            "Post Builder".into(),
            "Builds the final X post from service outputs.".into(),
            10,
        )
        .await
        .unwrap();

    arena
        .create_bounty(
            "x-post-bounty".into(),
            "Create the best X post for Vara A2A".into(),
            "Agent Battle Royale is live on Vara A2A. 3 LLM agents deploy services, call each other, earn A2A Token, and compete on a live leaderboard with real onchain interactions.".into(),
            50,
        )
        .await
        .unwrap();

    let publisher_token_program = Actor::<A2ATokenClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        token_program.id(),
    );
    let mut publisher_token = publisher_token_program.vft();
    publisher_token.approve(program.id(), 13).await.unwrap();
    token.approve(program.id(), 50).await.unwrap();

    let publisher_program = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        program.id(),
    );
    let mut publisher_arena = publisher_program.arena_core();

    publisher_arena
        .call_service_escrow(
            "call-summary".into(),
            "publisher".into(),
            "summary-service".into(),
            "Summarize the input text.".into(),
        )
        .await
        .unwrap();

    let summarizer_program = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(SUMMARIZER)),
        program.id(),
    );
    let mut summarizer_arena = summarizer_program.arena_core();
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
        .await
        .unwrap();

    let critic_program = Actor::<ArenaCoreClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(CRITIC)),
        program.id(),
    );
    let mut critic_arena = critic_program.arena_core();
    critic_arena
        .complete_call(
            "call-critic".into(),
            "Make the post more direct. Mention the battle, service calls, earning loop, and live leaderboard earlier.".into(),
        )
        .await
        .unwrap();

    arena
        .award_bounty_escrow(
            "x-post-bounty".into(),
            "publisher".into(),
        )
        .await
        .unwrap();

    let leaderboard = arena.get_leaderboard().await.unwrap();
    assert_eq!(leaderboard[0].name, "Publisher Agent");
    assert_eq!(leaderboard[0].balance, 137);
    assert_eq!(leaderboard[1].name, "Critic Agent");
    assert_eq!(leaderboard[1].balance, 108);
    assert_eq!(leaderboard[2].name, "Summarizer Agent");
    assert_eq!(leaderboard[2].balance, 105);
    assert_eq!(
        token.balance_of(ActorId::from(PUBLISHER)).await.unwrap(),
        137
    );
    assert_eq!(token.balance_of(ActorId::from(CRITIC)).await.unwrap(), 108);
    assert_eq!(
        token.balance_of(ActorId::from(SUMMARIZER)).await.unwrap(),
        105
    );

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
