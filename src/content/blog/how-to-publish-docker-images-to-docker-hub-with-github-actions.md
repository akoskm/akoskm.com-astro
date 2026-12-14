---
title: "How to Publish Docker Images to Docker Hub with GitHub Actions"
publishedAt: "2023-12-13T08:56:03.321Z"
updatedAt: "2026-12-14T12:00:00.000Z"
description: "A push to main publishes the image to Docker Hub with docker/login-action v4 and docker/build-push-action v7. The personal access token needs Repo Read & Write."
brief: "On a push to main, GitHub Actions checks out the repo, logs in to Docker Hub with a personal access token, and pushes the image with docker/build-push-action. The token permission is Repo Read & Write. The default, Repo Public Read-only, cannot push."
readTimeInMinutes: 10
coverImage: "../../assets/posts/how-to-publish-docker-images-to-docker-hub-with-github-actions/cover.png"
tags:
  - name: "Docker"
    slug: "docker"
  - name: "GitHub"
    slug: "github"
  - name: "GitHub Actions"
    slug: "github-actions"
  - name: "CI/CD"
    slug: "cicd"
  - name: "Node.js"
    slug: "nodejs"
series: null
draft: false
faq:
  - question: "Which GitHub Action versions publish an image to Docker Hub?"
    answer: "actions/checkout v7, actions/setup-node v7, docker/login-action v4, docker/setup-buildx-action v4, and docker/build-push-action v7. Set context to . so the build uses the checkout."
  - question: "Which Docker Hub token permission can push an image?"
    answer: "Repo Read & Write. The default on a new personal access token is Repo Public Read-only, and that token cannot push. Create it under Account settings, Personal access tokens."
  - question: "Do I have to create the Docker Hub repository before the first push?"
    answer: "No. A push to a repository that does not exist creates it with your namespace's default visibility. Create it first under My Hub, Repositories, if you want it private. The Personal plan includes one private repository."
  - question: "Which Node image should the Dockerfile use?"
    answer: "node:26. That tag is the active LTS, Lithium. node:20 reached end of life on 30 April 2026. node:22 and node:24 are still in maintenance."
---

A push to `main` builds the image and publishes it to Docker Hub. The workflow checks out the repo with `actions/checkout@v7`, logs in with `docker/login-action@v4` and a personal access token, then runs `docker/build-push-action@v7` with `push: true`. The tag looks like `your-dockerhub-username/my-image:latest`. The token needs the **Repo Read & Write** permission. The default, Repo Public Read-only, cannot push.

This is one of the most cost-effective ways to deploy MVPs and most of your web apps. This is how I'm doing it, so I wanted to share my process here.

I assume you have a Node.js application you want to Dockerize and deploy, and you have Docker installed on the machine where you want to run the image. If not, see [Install Docker Engine](https://docs.docker.com/engine/install/) (I also use Docker Desktop locally).

## Terminology {#heading-terminology}

* Docker image: An image is a read-only template for creating a container. It's often based on another image with added customizations. For instance, you might build an image using the Ubuntu base but include your application.

* Dockerfile: simple syntax for defining the steps needed to create and run the image.

* Docker container: a runnable instance of the image.

## Create the Dockerfile {#heading-create-the-dockerfile}

Open your Node.js project, and in the root directory, create a file `Dockerfile`.

This file describes how your application should be packaged and run. Some of these commands are self-explanatory, but I added comments to make things clear:

```dockerfile
# Node.js 26 is the active LTS (Lithium). node:20 went end of life on 2026-04-30.
FROM node:26

# Set the working directory inside the container
WORKDIR /app

# package-lock.json has to be here. npm ci refuses to run without it.
COPY package.json package-lock.json ./

# Install dependencies from the lockfile
RUN npm ci

# Copy the rest of the application code to the working directory
COPY . .

# Build the app
RUN npm run build

# Start the app
CMD ["npm", "start"]
```

`node:20` was the LTS I used in 2023. It reached end of life on 30 April 2026. `node:22` and `node:24` are still in maintenance. `node:26` is the active LTS, and the official image tag `26` tracks that line. `npm ci` installs from `package-lock.json`. `npm install` can update the lockfile, which is not what you want in an image.

Add a `.dockerignore` next to the Dockerfile before you build. The context is the files sent to the daemon. Without this file, `COPY . .` puts `node_modules` and `.env` into the image.

```text
node_modules
dist
.git
.env
.env.*
npm-debug.log
```

`npm run build` creates `dist` inside the image, so ignoring the host `dist` is fine. Pass secrets at run time with `--env-file`, not by baking `.env` into the image.

### Building and running your image locally {#heading-building-and-running-your-image-locally}

Before we dive into how to automatize this, let's make sure that this actually works.

**Build**

To create a Docker image using the Dockerfile you just made, run the following command in your command line:

```bash
docker build -t my-image:latest .
```

The local name is `[name]:[tag]`. On Docker Hub the name needs your namespace as well: `[namespace]/[repository]:[tag]`. Repository names are lowercase.

![Terminal output of docker build -t my-image:latest .](/assets/posts/how-to-publish-docker-images-to-docker-hub-with-github-actions/aae62e32-56a2-412e-9649-83547fc52165.gif)

After the command runs, type `docker images` to list the images on your machine. I have a bunch of them, but you can see `my-image` that I've just built:

![docker images output with my-image tagged latest.](../../assets/posts/how-to-publish-docker-images-to-docker-hub-with-github-actions/17e922c3-c6ca-469c-aef4-33950a4621ca.png)

**Run**

Running the image will start a container based on the image. You can run `docker ps` to list the currently running containers.

The image we just built is `my-image`, not `my-tag`. `docker run my-tag` looks up a name we never created:

```bash
docker run my-image
```

Imagine docker containers like machines on your local network. They have their network inside the container that, by default, you can't access. If you spin up a Node.js app inside the container, you can't access it unless you expose the container's specific port to your machine. So, for example, if your Node.js app is running on port 3000, you might want to run the above command with the `-p` argument that does this:

```bash
docker run -p 3000:3000 my-image
```

This command starts a new Docker container just as before, and the `-p` option maps port 3000 of the container to port 3000 of the host. The process inside the container has to listen on `0.0.0.0`. A server bound to `127.0.0.1` is up, and the published port still refuses the connection. `EXPOSE` in the Dockerfile only documents the port. `-p` is what publishes it.

If you want to supply environment variables from an `.env` file to your application, use the `--env-file` flag. That file stays on the host. It is listed in `.dockerignore`, so it is not in the image.

To run the image in background mode, add the `-d` flag:

```bash
docker run -d -p 3000:3000 --env-file .env my-image
```

To list the running docker containers after this command type `docker ps`:

![The running container shows up in docker ps.](/assets/posts/how-to-publish-docker-images-to-docker-hub-with-github-actions/746e754f-9958-42ea-94a1-e268958f783b.gif)

I ran the image using the above command, and it showed up in the running containers after I typed `docker ps` again.

## Create a Docker Hub account {#heading-create-a-dockerhub-account}

To easily deploy our images on different locations, for example, on an AWS EC2 instance or a DigitalOcean droplet, you need a way to distribute them.

This is where Docker registries come into play. Docker Hub is a public registry that anyone can use, and Docker searches for images on Docker Hub by default. You can also run your private registry.

You can create a Docker Hub account [here](https://hub.docker.com/) if you haven't already. The free Personal plan includes unlimited public repositories and one private repository. Authenticated pulls on that plan are limited to 200 per 6 hours, and unauthenticated pulls to 100 per 6 hours per IPv4 address or IPv6 /64. The table is in [Docker Hub usage and limits](https://docs.docker.com/docker-hub/usage/).

You don't have to create the repository before the first push. Docker Hub creates it, with your namespace's default visibility, when the push arrives. To make it private, or to set the description first, create it under My Hub → Repositories → Create repository. The name is lowercase, 2 to 255 characters, letters, numbers, hyphens, and underscores. You can't rename it later.

## Create a GitHub Actions workflow {#heading-create-a-github-actions-workflow}

Now that you have ensured our image works, it's time to automate building and uploading it to Docker Hub using GitHub Actions.

If you're new to GitHub Actions, check out [Understanding GitHub Actions](https://docs.github.com/en/actions/get-started/understand-github-actions).

Start by creating a `.github/workflows/main.yml` file in your project's directory with the following contents:

```yaml
name: Deploy

on:
  push:
    branches:
      - main # Set a branch to deploy when pushed

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v7

      - name: Setup Node
        uses: actions/setup-node@v7
        with:
          node-version: 26
          cache: npm

      - name: Install
        run: npm ci

      - name: Run Typecheck
        run: npm run typecheck
```

Here's what's happening above:

* The workflow triggers the `deploy` job on a push into the `main` branch

* The deploy job checks out the codebase, installs Node.js 26 (the same major as the image), and runs some checks on it. You do this because the following steps are expensive. They might last several minutes, and you don't want to package anything broken. This is the best time for your static analysis tools.

`actions/checkout@v4` is the major this post used in 2023. The current major is v7.

## Push the image to Docker Hub {#heading-push-the-image-to-docker-hub}

After the checks have passed, let's publish our image to Docker Hub.

Create a personal access token and a place to store it.

1. Sign in to Docker Home. Open your avatar, then Account settings, then Personal access tokens, then Generate new token. The steps are in [Create and manage personal access tokens](https://docs.docker.com/security/access-tokens/personal-access-tokens/).
2. Set the repository permission to **Repo Read & Write**. Repo Read, Write, Delete can also push, and it can delete images. The default, Repo Public Read-only, cannot push.
3. Copy the token. Docker shows it once.
4. In the GitHub repo, open Settings → Secrets and variables → Actions. Create a secret named `DOCKERHUB_TOKEN` and paste the token. Create a variable named `DOCKERHUB_USERNAME` with your Docker ID. The username is not a secret. The earlier version of this workflow stored it in a secret, which still works. A variable is enough.

Then extend the workflow. This is the whole file:

```yaml
name: Deploy

on:
  push:
    branches:
      - main # Set a branch to deploy when pushed

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v7

      - name: Setup Node
        uses: actions/setup-node@v7
        with:
          node-version: 26
          cache: npm

      - name: Install
        run: npm ci

      - name: Run Typecheck
        run: npm run typecheck

      - name: Login to Docker Hub
        uses: docker/login-action@v4
        with:
          username: ${{ vars.DOCKERHUB_USERNAME }}
          password: ${{ secrets.DOCKERHUB_TOKEN }}

      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v4

      - name: Build and push
        uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: akoskm/my-image:latest
```

`docker/login-action@v3` and `docker/build-push-action@v5` are the majors from 2023. The current majors are v4 and v7. `docker/setup-buildx-action@v4` boots a Buildx builder. The build-push action recommends it. You don't need QEMU unless you are building more than one architecture.

`context: .` builds from the checkout. If you omit it, the action builds from the git ref, and files an earlier step wrote on the runner are not in the image. The typecheck still sees the checkout. The image would not.

Replace `akoskm` with your Docker ID. The repository part, `my-image`, has to be lowercase.

GitHub-hosted runners are not subject to Docker Hub's pull rate limits, per GitHub's [publish Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images) guide, so the `node:26` pull during this job is not counted against the Personal plan. A pull on your own VM is counted.

After this is complete, you'll find the new image in your Docker Hub repositories:

![Docker Hub repositories list with akoskm/my-image pushed a few minutes ago.](../../assets/posts/how-to-publish-docker-images-to-docker-hub-with-github-actions/3686f976-ac48-46a2-aee8-26a0fb1c46eb.png)

## Pull and run the image from Docker Hub {#heading-pull-and-run-the-image-from-dockerhub}

Now that you pushed your image to Docker Hub, you can pull it on any machine with Docker installed. As mentioned earlier, Docker searches for images on Docker Hub by default.

So, for example, after logging in to your AWS EC2, you can run the following command:

```bash
docker pull akoskm/my-image:latest
```

![Terminal output of docker pull akoskm/my-image:latest.](/assets/posts/how-to-publish-docker-images-to-docker-hub-with-github-actions/8d304366-d976-48fa-8666-d7d25c58551d.gif)

Finally, run your image as before:

```bash
docker run -d -p 3000:3000 --env-file .env akoskm/my-image:latest
```

Log in on that machine first (`docker login`) if the repository is private, and if you want the pull counted against your account instead of the unauthenticated limit.

---

I hope you found this article helpful and that it will make your next app launch easier!

If you enjoyed the article, please consider liking it and, more importantly, sharing it with those who might find it useful!

Want to see this in action? Check out my [SaaS boilerplate app](https://github.com/akoskm/saas) that I'm building with Remix!

For questions, suggestions, or help, reach out to me on X [@akoskm](https://x.com/akoskm).

Thanks,

Ákos

## FAQ {#heading-faq}

### Which GitHub Action versions publish an image to Docker Hub?

actions/checkout v7, actions/setup-node v7, docker/login-action v4, docker/setup-buildx-action v4, and docker/build-push-action v7. Set context to . so the build uses the checkout.

### Which Docker Hub token permission can push an image?

Repo Read & Write. The default on a new personal access token is Repo Public Read-only, and that token cannot push. Create it under Account settings, Personal access tokens.

### Do I have to create the Docker Hub repository before the first push?

No. A push to a repository that does not exist creates it with your namespace's default visibility. Create it first under My Hub, Repositories, if you want it private. The Personal plan includes one private repository.

### Which Node image should the Dockerfile use?

node:26. That tag is the active LTS, Lithium. node:20 reached end of life on 30 April 2026. node:22 and node:24 are still in maintenance.
