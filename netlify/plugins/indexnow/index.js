module.exports = {
  async onSuccess() {
    try {
      const { pingIndexNow } = await import("./ping.mjs");
      await pingIndexNow();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`IndexNow: ${message}`);
    }
  },
};
