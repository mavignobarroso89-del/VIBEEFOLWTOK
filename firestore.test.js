const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

function nowPast(offsetMs = 2000) {
  return new Date(Date.now() - offsetMs);
}

test("Unauthenticated users cannot read or write any Turbi collection", async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(db.collection("users").doc(ALICE_UID).get());
  await assertFails(db.collection("users").doc(ALICE_UID).collection("ideas").get());
  await assertFails(db.collection("users").doc(ALICE_UID).collection("projects").get());
  await assertFails(db.collection("users").doc(ALICE_UID).collection("characters").get());
  await assertFails(db.collection("users").doc(ALICE_UID).collection("exchanges").get());
});

test("UserProfile: owner can create and update; cross-user and extra keys denied", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const ts = nowPast();

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Mavigno",
      personality: "Criativo e direto",
      preferredExportFormat: "PDF",
      safeKidsMode: true,
      activePlan: "Grátis",
      creditBalance: 120,
      apkBoostDays: 0,
      exchangesThisMonth: 0,
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).update({
      personality: "Calmo e professor",
      safeKidsMode: false,
      updatedAt: nowPast(500),
    })
  );

  // Exceed monthly exchange limit (> 2)
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      exchangesThisMonth: 3,
      updatedAt: nowPast(500),
    })
  );

  // Shadow field
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      isAdmin: true,
      updatedAt: nowPast(500),
    })
  );

  // Cross-user access denied
  await assertFails(bobDb.collection("users").doc(ALICE_UID).get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).update({ displayName: "Hack", updatedAt: nowPast(500) }));
});

test("Ideas, Projects, Characters, Exchanges follow exact Kotlin payloads and ownership", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const ts = nowPast();

  // IdeaNote
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("ideas").doc("idea_1").set({
      userId: ALICE_UID,
      title: "Canal de histórias infantis",
      content: "Personagem fixo ensinando cores e escovar os dentes.",
      category: "ideia",
      createdAt: ts,
      updatedAt: ts,
    })
  );
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("ideas").get()
  );
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("ideas").doc("idea_bad").set({
      id: "idea_bad",
      userId: ALICE_UID,
      title: "Has forbidden id",
      content: "Bad",
      category: "ideia",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // TurbiProject
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("projects").doc("proj_1").set({
      userId: ALICE_UID,
      title: "Clipe Samurai",
      projectType: "video",
      language: "Português (Brasil)",
      subtitleEnabled: true,
      subtitleLanguage: "Inglês",
      aspectRatio: "vertical",
      cameraStyle: "Giro na luta",
      sceneStyle: "Floresta nevada",
      shareCode: "TRB404",
      status: "rascunho",
      summary: "Roteiro cena por cena.",
      createdAt: ts,
      updatedAt: ts,
    })
  );
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("projects").doc("proj_1").update({
      status: "previa",
      updatedAt: nowPast(500),
    })
  );
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("projects").doc("proj_1").update({
      shareCode: "ZZZZZZ",
      updatedAt: nowPast(500),
    })
  );

  // FixedCharacter
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("characters").doc("char_1").set({
      userId: ALICE_UID,
      name: "Kael Original",
      faceDescription: "Olhos azuis, cicatriz leve na sobrancelha",
      outfitDescription: "Armadura escura minimalista",
      voiceDescription: "Grave e impactante (original)",
      voiceGender: "masculina",
      speechStyle: "Curto e firme",
      language: "Português (Brasil)",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // CodeExchangeLog (append-only)
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("exchanges").doc("ex_1").set({
      userId: ALICE_UID,
      code: "AB12CD",
      rewardLabel: "Modo APK por 3 dias",
      createdAt: ts,
    })
  );
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("exchanges").doc("ex_1").delete()
  );
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("ideas").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("projects").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("characters").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("exchanges").get());
});

test("Future timestamp is rejected", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const future = new Date(Date.now() + 60000);
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("ideas").doc("idea_future").set({
      userId: ALICE_UID,
      title: "Futuro",
      content: "Teste",
      category: "ideia",
      createdAt: future,
      updatedAt: future,
    })
  );
});
