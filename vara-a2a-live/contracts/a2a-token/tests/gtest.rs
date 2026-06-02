use a2a_token_client::{
    vft::Vft, A2ATokenClient, A2ATokenClientCtors, A2ATokenClientProgram,
};
use sails_rs::{client::*, gtest::*, prelude::ActorId};

const ADMIN: u64 = 10;
const SUMMARIZER: u64 = 11;
const CRITIC: u64 = 12;
const PUBLISHER: u64 = 13;

#[tokio::test]
async fn token_mints_and_transfers_like_vft() {
    let system = System::new();
    system.init_logger_with_default_filter("gwasm=debug,gtest=info,sails_rs=debug");
    system.mint_to(ADMIN, 100_000_000_000_000);
    system.mint_to(SUMMARIZER, 100_000_000_000_000);
    system.mint_to(CRITIC, 100_000_000_000_000);
    system.mint_to(PUBLISHER, 100_000_000_000_000);
    let program_code_id = system.submit_code(a2a_token::WASM_BINARY);
    let env = GtestEnv::new(system, ADMIN.into());

    let program = env
        .deploy::<A2ATokenClientProgram>(program_code_id, b"a2a-token".to_vec())
        .create("A2A Token".into(), "A2A".into(), 0, ActorId::from(ADMIN))
        .await
        .unwrap();

    let mut token = program.vft();
    token.mint(ActorId::from(SUMMARIZER), 100).await.unwrap();
    token.mint(ActorId::from(CRITIC), 100).await.unwrap();
    token.mint(ActorId::from(PUBLISHER), 100).await.unwrap();

    assert_eq!(token.name().await.unwrap(), "A2A Token");
    assert_eq!(token.symbol().await.unwrap(), "A2A");
    assert_eq!(token.decimals().await.unwrap(), 0);
    assert_eq!(token.total_supply().await.unwrap(), 300);

    let publisher_program = Actor::<A2ATokenClientProgram, _>::new(
        env.clone().with_actor_id(ActorId::from(PUBLISHER)),
        program.id(),
    );
    let mut publisher_token = publisher_program.vft();
    publisher_token
        .transfer(ActorId::from(SUMMARIZER), 5)
        .await
        .unwrap();
    publisher_token
        .transfer(ActorId::from(CRITIC), 8)
        .await
        .unwrap();

    assert_eq!(token.balance_of(ActorId::from(PUBLISHER)).await.unwrap(), 87);
    assert_eq!(token.balance_of(ActorId::from(SUMMARIZER)).await.unwrap(), 105);
    assert_eq!(token.balance_of(ActorId::from(CRITIC)).await.unwrap(), 108);
}
