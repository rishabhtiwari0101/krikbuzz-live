import { createApp } from "./app";
const instance = await createApp();
const port = Number(process.env.PORT || 3000);
instance.server.listen(port, "0.0.0.0", () => {
  console.log("Krikbuzz Live http://localhost:" + port);
  instance.start();
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await instance.close();
    process.exit();
  });
