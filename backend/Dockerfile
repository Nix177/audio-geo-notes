# Use a lightweight Node.js image
FROM node:22-alpine

# Set the working directory inside the container
WORKDIR /app

# Copy package.json and package-lock.json first to leverage Docker cache
COPY package*.json ./

# Install dependencies (ci for clean install)
RUN npm ci --omit=dev --ignore-scripts

# Copy the rest of the application code
COPY src ./src

# Create a directory for persistent data (database and uploads)
# Mount a persistent volume here for both JSON and audio.
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
VOLUME /data

# Set environment variables for persistence
ENV DB_PATH=/data/notes.json
ENV UPLOADS_DIR=/data/uploads
ENV PORT=4000
ENV HOST=0.0.0.0

# Expose the API port
EXPOSE 4000

# Command to start the application
CMD ["node", "src/index.js"]
