import { replica } from "./relay";
import { createApp } from "./app";
if (process.env.PRIMARY_URL && !process.env.REDIS_URL)
  throw Error("Set REDIS_URL for relay");
const instance = process.env.PRIMARY_URL
  ? await replica(process.env.REDIS_URL!, process.env.PRIMARY_URL)
  : await createApp();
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
