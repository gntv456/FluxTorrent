import { createServer } from "node:http";
import next from "next";
const port = 3287;
const hostname = "127.0.0.1";
process.env.API_SERVER_URL = "http://127.0.0.1:18286";
const setup = await fetch(
  process.env.API_SERVER_URL + "/api/v1/setup/status",
).then((r) => r.json());
if (setup.data?.site_name !== "TIDE · UX")
  throw Error("Isolated site required");
const app = next({ dev: false, hostname, port });
await app.prepare();
createServer(app.getRequestHandler()).listen(port, hostname, () =>
  console.log("test instance", process.pid),
);
